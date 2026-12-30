import test from 'node:test';
import assert from 'node:assert/strict';
import {products, features, cost, estimate, breakdownError, units} from '../hub/pricing.ts';

test('Cada producto requiere tarifa y una funcionalidad válida, sin exponer horas ni tarifa en el alcance', () => {
  assert.equal(products.length, 10);
  const photo = features(products.findIndex((p) => p.name === 'Fotografía'));
  assert.ok(photo.some((f) => f.name.includes('fotográfica')));
  assert.ok(photo.every((f) => !f.name.includes('producción')));
  products.forEach((p, i) => {
    const lines = features(i);
    assert.ok(lines.length >= 3);
    for (const input of ['', '-1', '0', '1.111', '10e3', 'NaN', 'Infinity', ' ', '9,000.00'])
      assert.equal(estimate(lines, input, 'PEN'), null);
    assert.equal(
      estimate(
        lines.map((l) => ({...l, selected: false})),
        '10',
        'PEN',
      ),
      null,
    );
    const q = estimate(lines, '55,30', 'PEN');
    assert.ok(q.total > 0);
    assert.equal(breakdownError({...q, amount: q.total, currency: 'PEN'}), '');
    assert.doesNotMatch(q.description, /tarifa|por hora|55,30/i);
    assert.ok(lines.every((l) => q.description.includes(l.name) === l.selected));
  });
});
test('Se redondea al céntimo por funcionalidad y se comprueban moneda, total y límites', () => {
  const lines = [
    {name: 'Apoyo', hours: '1,50', selected: true},
    {name: 'Ajuste', hours: '0.50', selected: true},
  ];
  assert.equal(units('0,50'), 50);
  assert.equal(cost('0.50', '5.55'), 278);
  const result = estimate(lines, '5.55', 'USD');
  assert.deepEqual(result, {total: 11.11, description: 'Apoyo · US$ 8.33\nAjuste · US$ 2.78'});
  const q = {...result, currency: 'USD', amount: 11.11};
  assert.equal(breakdownError(q), '');
  assert.match(breakdownError({...q, currency: 'PEN'}), /moneda/);
  assert.match(breakdownError({...q, amount: 11.1}), /importe/);
  assert.equal(estimate([{...lines[0], name: ' '}], '10', 'USD'), null);
  assert.equal(estimate([{...lines[0], hours: '999999'}], '999999', 'USD'), null);
  assert.equal(breakdownError({description: 'Alcance manual sin desglose'}), '');
});
