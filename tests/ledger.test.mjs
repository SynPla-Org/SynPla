import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUnits, decimal, initialPlan, settlement, balance, fundBalance} from '../hub/ledger.ts';

const plan = {
  projectId: 'proyecto',
  currency: 'PEN',
  budget: 980000,
  darioBps: 5000,
  companyBps: 0,
  version: 1,
};
const row = (kind, cents, party = 'company', fields = {}) => ({
  projectId: plan.projectId,
  currency: 'PEN',
  kind,
  cents,
  party,
  voidedAt: '',
  ...fields,
});

test('La cotización sugiere un acuerdo, no un ingreso. Se conservan los céntimos', () => {
  const example = initialPlan({id: 'proyecto'}, {currency: 'USD', amount: 36.29});
  assert.equal(example.budget, 3629);
  assert.equal(example.currency, 'USD');
  assert.equal(settlement([], example).receivable, 3629);
  assert.equal(settlement([], example).cash, 0);
  assert.equal(initialPlan({id: 'otro'}).budget, null);
  for (const s of ['0.001', '-1', '1e2', '10,123', '1,012.44', '', 'Infinity', 'NaN'])
    assert.equal(parseUnits(s), null);
  assert.equal(parseUnits(' 33,33 '), 3333);
  assert.equal(parseUnits('0.1'), 10);
  assert.equal(parseUnits('0'), 0);
  for (const n of [0, 1, 6, 10, 3000, 3004, 9999999999]) assert.equal(parseUnits(decimal(n)), n);
});
test('Un adelanto reduce el saldo, el gasto personal se reembolsa y el pago al socio solo reduce la caja y su saldo', () => {
  const entries = [
    row('advance', 490000),
    row('income', 100000),
    row('expense', 30000),
    row('expense', 15000, 'ian'),
    row('payout', 50000, 'dario'),
  ];
  const state = settlement(entries, plan);
  assert.equal(state.net, 590000);
  assert.equal(state.receivable, 390000);
  assert.equal(state.expense, 45000);
  assert.equal(state.result, 545000);
  assert.deepEqual(state.dario, {
    split: 272500,
    costs: 0,
    paid: 50000,
    due: 222500,
    projected: 467500,
  });
  assert.deepEqual(state.ian, {
    split: 272500,
    costs: 15000,
    paid: 0,
    due: 287500,
    projected: 467500,
  });
  assert.equal(state.cash, 510000);
  assert.equal(state.dario.due + state.ian.due, state.cash);
  entries.push(row('expense', 25000, 'company', {projectId: ''}));
  assert.equal(balance(entries).cash, 485000);
  assert.deepEqual(settlement(entries, plan), state);
});
test('La devolución reduce el cobro. Movimientos anulados, de otro proyecto o de otra moneda no intervienen', () => {
  const entries = [
    row('advance', 10001),
    row('refund', 2000),
    row('expense', 3000, 'company', {voidedAt: 'anulado'}),
    row('expense', 10000, 'company', {currency: 'USD'}),
    row('payout', 6000, 'ian', {projectId: 'otro'}),
  ];
  const state = settlement(entries, plan);
  assert.equal(state.net, 8001);
  assert.equal(state.cash, 8001);
  assert.equal(state.dario.due, 4001);
  assert.equal(state.ian.due, 4000);
  assert.equal(state.receivable, 971999);
});
test('No se reparte un déficit. Se ven el exceso de pago, el exceso de cobro y los saldos sin definir', () => {
  const state = settlement(
    [row('income', 100), row('expense', 200, 'ian'), row('payout', 30, 'dario')],
    plan,
  );
  assert.equal(state.result, -100);
  assert.equal(state.cash, 70);
  assert.equal(state.dario.split, 0);
  assert.equal(state.ian.split, 0);
  assert.equal(state.dario.due, -30);
  assert.equal(state.ian.due, 200);
  assert.equal(settlement([row('income', 990000)], plan).receivable, -10000);
  const none = settlement([row('income', 900)], {
    ...plan,
    budget: null,
    darioBps: null,
    companyBps: null,
  });
  assert.equal(none.receivable, null);
  assert.equal(none.dario.due, null);
  assert.equal(none.dario.projected, null);
  assert.equal(none.ian.due, null);
});
test('Cualquier reparto, incluido un porcentaje fraccionario, conserva exactamente los céntimos', () => {
  for (const darioBps of [0, 1, 1000, 3333, 5000, 6789, 9999, 10000]) {
    for (const amount of [1, 3, 7, 1500001, 9655678999]) {
      const state = settlement([row('income', amount)], {...plan, darioBps});
      assert.equal(state.ian.split + state.dario.split, amount);
      assert.ok(Math.abs(state.dario.split - (amount * darioBps) / 10000) <= 0.500001);
    }
  }
});

test('El fondo conserva su 20 %, los reembolsos y pagos no alteran el reparto y las compras generales salen del fondo', () => {
  const p = initialPlan({id: plan.projectId}, {amount: 5000, currency: 'PEN'});
  const rows = [
    row('advance', 300000),
    row('expense', 50000, 'ian'),
    row('expense', 15000, 'company', {projectId: ''}),
  ];
  const s = settlement(rows, p);
  assert.deepEqual(
    [s.dario.due, s.ian.due, s.reserve, s.projectedReserve],
    [100000, 150000, 50000, 90000],
  );
  assert.equal(fundBalance(rows, [s]).available, 35000);
  rows.push(row('payout', 120000, 'ian'));
  const after = settlement(rows, p);
  const f = fundBalance(rows, [after]);
  assert.equal(f.owed, 130000);
  assert.equal(f.available, 35000);
  assert.equal(f.owed + f.available, f.cash);
  rows.push(row('expense', 40000, 'company', {projectId: ''}));
  assert.equal(fundBalance(rows, [after]).available, -5000);
  assert.equal(
    fundBalance([row('expense', 2400)], [settlement([row('expense', 2400)], p)]).available,
    -2400,
  );
});
test('SYNPLA no usa repartos pendientes ni fondos que ya salieron de la caja', () => {
  const rows = [row('income', 10000)];
  const hold = settlement(rows, {...plan, darioBps: null, companyBps: null});
  assert.equal(fundBalance(rows, [hold]).available, 0);
  assert.equal(fundBalance(rows, [hold]).pending, 10000);
  rows.push(row('payout', 5500, 'dario'));
  const settled = settlement(rows, {...plan, darioBps: 4000, companyBps: 2000});
  assert.equal(fundBalance(rows, [settled]).available, 500);
});
test('Los tres porcentajes conservan todos los céntimos incluso con cantidades pequeñas', () => {
  for (const companyBps of [0, 1, 2000, 3334, 5000, 9999, 10000]) {
    for (const darioBps of [0, Math.floor((10000 - companyBps) / 2), 10000 - companyBps]) {
      for (const n of [1, 2, 3, 5, 18, 9876543219]) {
        const s = settlement([row('income', n)], {...plan, darioBps, companyBps});
        assert.equal(s.dario.split + s.ian.split + s.reserve, n);
        assert.ok(Math.min(s.dario.split, s.ian.split, s.reserve) >= 0);
        assert.ok(Math.abs(s.reserve - (n * companyBps) / 10000) < 1);
      }
    }
  }
});
