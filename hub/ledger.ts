import type {Project, Quote} from './model';

export const kindLabels = {
  advance: 'Adelanto',
  income: 'Ingreso',
  expense: 'Gasto',
  payout: 'Pago a socio',
  refund: 'Devolución al cliente',
};
export const partyLabels = {company: 'SYNPLA', dario: 'Darío', ian: 'Ian'};
export type Currency = 'PEN' | 'USD';
export type Party = keyof typeof partyLabels;
export type Member = Exclude<Party, 'company'>;
export type EntryKind = keyof typeof kindLabels;
export type Plan = {
  projectId: string;
  currency: Currency;
  budget: number | null;
  darioBps: number | null;
  companyBps: number | null;
  version: number;
};
export type EntryInput = {
  id: string;
  projectId: string;
  currency: Currency;
  kind: EntryKind;
  cents: number;
  date: string;
  note: string;
  party: Party;
};
export type Entry = EntryInput & {
  author: 0 | 1;
  createdAt: string;
  voidedAt: string;
  voidedBy: 0 | 1 | null;
};
export type Ledger = {plans: Plan[]; entries: Entry[]};
export type FinanceRequest =
  {kind: 'plan'; item: Plan} | {kind: 'entry'; item: EntryInput} | {kind: 'void'; id: string};
export const partners: Member[] = ['dario', 'ian'];

// Las cantidades y los porcentajes se conservan como enteros de dos decimales.
export function parseUnits(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,8})(?:[.,](\d{1,2}))?$/);
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : null;
}
export const decimal = (units: number | null) =>
  units === null ? '' : (units / 100).toFixed(2).replace(/\.00$/, '');
export const pct = (bps: number) => decimal(bps).replace('.', ',') + ' %';
export function format(cents: number, currency: Currency) {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function initialPlan(project: Project, quote?: Quote): Plan {
  return {
    projectId: project.id,
    currency: quote?.currency ?? 'PEN',
    budget: quote ? Math.round(quote.amount * 100) : null,
    darioBps: 4000,
    companyBps: 2000,
    version: 0,
  };
}

export function balance(entries: Entry[]) {
  const out = {income: 0, advance: 0, expense: 0, refund: 0, payout: 0};
  const personal = {dario: 0, ian: 0},
    paid = {dario: 0, ian: 0};
  for (const e of entries) {
    if (e.voidedAt) continue;
    out[e.kind] += e.cents;
    if (e.party === 'company') continue;
    if (e.kind === 'expense') personal[e.party] += e.cents;
    if (e.kind === 'payout') paid[e.party] += e.cents;
  }
  const net = out.advance + out.income - out.refund;
  const result = net - out.expense;
  const cash = result + personal.ian + personal.dario - out.payout;
  return {...out, personal, paid, net, result, cash};
}

// Método de restos mayores para que ningún céntimo se pierda ni se asigne dos veces.
function allocate(n: number | null, plan: Plan) {
  const {darioBps: d, companyBps: c} = plan;
  if (n === null || d === null || c === null) return {dario: null, ian: null, company: null};
  const units = [d, 10000 - d - c, c].map((bps) => BigInt(n) * BigInt(bps));
  const parts = units.map((u) => Number(u / 10000n));
  const order = units.map((u, i) => ({i, rem: Number(u % 10000n)})).sort((a, b) => b.rem - a.rem);
  const rest = n - parts[0] - parts[1] - parts[2];
  for (let j = 0; j < rest; j++) parts[order[j].i]++;
  return {dario: parts[0], ian: parts[1], company: parts[2]};
}

// Se aplica el porcentaje solo al excedente cobrado. Los pagos ya hechos se descuentan
// del total correspondiente a cada socio, incluidas las devoluciones de gastos.
export function settlement(entries: Entry[], plan: Plan) {
  const raw = balance(
    entries.filter((e) => e.projectId === plan.projectId && e.currency === plan.currency),
  );
  const {result, net, personal, paid} = raw;
  const profit = Math.max(0, result);
  const shares = allocate(profit, plan);
  const forecast = allocate(
    plan.budget === null ? null : Math.max(0, plan.budget - raw.expense),
    plan,
  );
  function position(key: Member) {
    const split = shares[key],
      projected = forecast[key];
    const due = split === null ? null : split + personal[key] - paid[key];
    return {paid: paid[key], costs: personal[key], split, due, projected};
  }
  return {
    ...raw,
    profit,
    dario: position('dario'),
    ian: position('ian'),
    reserve: shares.company,
    projectedReserve: forecast.company,
    receivable: plan.budget === null ? null : plan.budget - net,
  };
}

// Solo se computan aportes confirmados en la misma moneda. Un reparto pendiente
// queda fuera del fondo. Los déficits y el efectivo comprometido limitan su uso.
export function fundBalance(rows: Entry[], projects: ReturnType<typeof settlement>[]) {
  const general = balance(rows.filter((e) => !e.projectId));
  const cash = balance(rows).cash;
  let assigned = 0,
    deficit = 0,
    owed = 0,
    pending = 0;
  for (const p of projects) {
    assigned += p.reserve ?? 0;
    deficit += Math.max(0, -p.result);
    if (p.reserve === null) pending += p.profit;
    for (const key of partners) owed += Math.max(0, p[key].due ?? p[key].costs - p[key].paid);
  }
  const fund = assigned + general.result - deficit;
  const available = Math.min(fund, cash - owed);
  return {assigned, general, deficit, owed, pending, cash, fund, available};
}
