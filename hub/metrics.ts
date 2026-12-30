export type Period = 7 | 30;
export const demos = ['stock', 'store', 'flow'] as const;
type Demo = (typeof demos)[number];
type DemoCounts = {opened: number; tried: number; confirmed: number};
const fields = ['visits', 'tried', 'started', 'reviewed', 'confirmed', 'whatsapp'] as const;
export type Counts = Record<(typeof fields)[number], number> & {
  demos: Record<Demo, DemoCounts>;
};
export type Row = Counts & {date: string};
export type Report = {days: Period; current: Row[]; previous: Row[]};
export type Metric = 'visits' | 'tried' | 'confirmed' | 'rate';

function count(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

export function checkReport(report: Report, days: Period) {
  for (const rows of [report.current, report.previous]) {
    if (
      report.days !== days ||
      !Array.isArray(rows) ||
      rows.length !== days ||
      rows.some(
        (row: Row) =>
          !row ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
          !Number.isFinite(Date.parse(row.date)) ||
          fields.some((key) => !count(row[key])) ||
          demos.some((key) => {
            const demo = row.demos?.[key];
            return !demo || !count(demo.opened) || !count(demo.tried) || !count(demo.confirmed);
          }),
      )
    )
      throw Error('El informe llegó incompleto. Vuelve a consultar el periodo.');
  }
}

export function totals(rows: Row[]) {
  const demo = (): DemoCounts => ({opened: 0, tried: 0, confirmed: 0});
  const total: Counts = {
    visits: 0,
    tried: 0,
    started: 0,
    reviewed: 0,
    confirmed: 0,
    whatsapp: 0,
    demos: {stock: demo(), store: demo(), flow: demo()},
  };
  for (const row of rows) {
    for (const key of fields) total[key] += row[key];
    for (const key of demos) {
      const d = total.demos[key];
      const daily = row.demos[key];
      d.opened += daily.opened;
      d.tried += daily.tried;
      d.confirmed += daily.confirmed;
    }
  }
  return total;
}

const number = new Intl.NumberFormat('es-PE');
const decimal = new Intl.NumberFormat('es-PE', {maximumFractionDigits: 1});
export const format = (value: number) => number.format(value);
export const ratio = (n: number, base: number) => (base ? (100 * n) / base : null);
export const percentage = (value: number | null) =>
  value === null ? '—' : decimal.format(value) + ' %';
export const metricValue = (row: Counts, key: Metric) =>
  key === 'rate' ? ratio(row.confirmed, row.visits) : row[key];
export const metricText = (row: Counts, key: Metric) =>
  key === 'rate' ? percentage(metricValue(row, key)) : format(row[key]);

export function comparison(current: Counts, previous: Counts, key: Metric) {
  const now = metricValue(current, key);
  const before = metricValue(previous, key);
  if (now === null || !previous.visits || before === null) return 'Sin base comparable';
  const delta = Math.round((now - before) * 10) / 10;
  if (!delta) return 'Sin variación';
  return (
    (delta > 0 ? '+' : '−') +
    decimal.format(Math.abs(delta)) +
    (key === 'rate' ? ' pp' : '') +
    ' vs. anterior'
  );
}

// Muestra la pérdida relativa entre pasos y advierte si hay poca base. La diferencia de
// recuentos incluye sesiones en curso y no demuestra por qué se sale alguien.
export function nextCheck(row: Counts) {
  const steps = [
    {
      from: row.visits,
      to: row.started,
      where: 'del sitio al formulario',
      idea: 'Prueba que el botón de cotizar se vea en el celular y que lleve al formulario.',
    },
    {
      from: row.started,
      to: row.reviewed,
      where: 'del formulario al resumen',
      idea: 'Revisa los campos obligatorios y comprueba que se pueda corregir un error en el celular.',
    },
    {
      from: row.reviewed,
      to: row.confirmed,
      where: 'del resumen al registro',
      idea: 'Comprueba que el botón de registro se entienda y que el servidor confirme el envío. Algunas visitas pueden preferir WhatsApp.',
    },
  ];
  const largest = steps
    .filter((s) => s.from > 0 && s.to < s.from)
    .sort((a, b) => a.to / a.from - b.to / b.from)[0];
  if (!largest)
    return 'Todas las visitas medidas llegaron al registro. Compara otro periodo antes de cambiar el recorrido.';
  const loss = percentage(ratio(largest.from - largest.to, largest.from));
  const caveat =
    largest.from < 30 ? 'Hay pocas observaciones para identificar una tendencia. ' : '';
  return (
    'Mayor caída relativa ' +
    largest.where +
    ' · ' +
    loss +
    ' (' +
    format(largest.from - largest.to) +
    ' de ' +
    format(largest.from) +
    '). ' +
    caveat +
    largest.idea
  );
}
