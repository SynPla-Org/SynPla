import test from 'node:test';
import assert from 'node:assert/strict';
import {totals, checkReport, comparison, metricValue, nextCheck} from '../hub/metrics.ts';

test('La conversión divide las visitas del periodo y no promedia tasas por día', () => {
  const a = totals([]),
    b = totals([]);
  Object.assign(a, {visits: 1, tried: 1, started: 1, reviewed: 1, confirmed: 1});
  Object.assign(b, {visits: 99, tried: 2, started: 2, reviewed: 2, confirmed: 1});
  a.demos.stock = {opened: 1, tried: 1, confirmed: 0};
  a.demos.flow = {opened: 1, tried: 1, confirmed: 1};
  const total = totals([a, b]);
  assert.equal(metricValue(total, 'rate'), 2);
  assert.equal(metricValue(total, 'tried'), 3);
  assert.equal(total.demos.flow.confirmed, 1);
  assert.equal(total.confirmed - total.demos.flow.confirmed, 1);
  assert.equal(metricValue(totals([]), 'rate'), null);
  assert.equal(comparison(a, totals([]), 'rate'), 'Sin base comparable');
  assert.match(nextCheck(total), /formulario/);
});

test('La vista distingue los ceros válidos de una respuesta parcial o de otro periodo', () => {
  const current = Array.from({length: 7}, (_, i) => ({...totals([]), date: '2026-08-0' + (i + 1)}));
  const report = {days: 7, current, previous: structuredClone(current)};
  assert.doesNotThrow(() => checkReport(report, 7));
  assert.throws(() => checkReport(report, 30));
  delete report.previous[0].demos.store;
  assert.throws(() => checkReport(report, 7));
});
