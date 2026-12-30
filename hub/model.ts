export type Stage = 'new' | 'contacted' | 'quoted' | 'negotiation' | 'won' | 'lost';
export type Client = {
  id: string;
  name: string;
  phone: string;
  service: string;
  budget: string;
  detail: string;
  advisor: 0 | 1;
  stage: Stage;
  followUp: string;
  nextAction: string;
  createdAt: string;
  version: number;
};
export type Quote = {
  id: string;
  clientId: string;
  number: string;
  title: string;
  description: string;
  terms?: string;
  currency: 'PEN' | 'USD';
  amount: number;
  status: 'draft' | 'sent' | 'accepted' | 'rejected';
  validUntil: string;
  createdAt: string;
  version: number;
};
export type User = {email: string; name: string; advisor: 0 | 1};
export type StaffUser = {role: 'staff'; id: string; name: string; email: string};
export type Auth = {
  user: User | StaffUser | null;
  staff?: Omit<StaffUser, 'role'>[];
  staffRequests?: {id: string; email: string}[];
  clientId?: string;
  nonce?: string;
  partner?: string | null;
  requests?: {id: string; email: string}[];
};
export type Project = {
  id: string;
  clientId: string;
  quoteId: string;
  title: string;
  advisor: 0 | 1;
  status: 'planned' | 'active' | 'paused' | 'done';
  due: string;
  repo: string;
  tasks: {title: string; done: boolean}[];
  createdAt: string;
  version: number;
};
export type Data = {clients: Client[]; quotes: Quote[]; projects: Project[]};
export const stages: Record<Stage, string> = {
  new: 'Nuevos',
  contacted: 'Contactados',
  quoted: 'Cotizados',
  negotiation: 'En negociación',
  won: 'Ganados',
  lost: 'Perdidos',
};
export const keys = Object.keys(stages) as Stage[];
export const team = ['Ian', 'Darío'];
export const openClient = (c: Client) => c.stage !== 'won' && c.stage !== 'lost';
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
export const afterDays = (start: string, n: number) =>
  new Date(Date.parse(start + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const day = (s: string) =>
  s
    ? new Intl.DateTimeFormat('es-PE', {day: 'numeric', month: 'short', timeZone: 'UTC'})
        .format(new Date(s + 'T12:00:00Z'))
        .replace('.', '')
    : 'Sin fecha';
export const money = (n: number, currency: string) =>
  new Intl.NumberFormat('es-PE', {style: 'currency', currency, maximumFractionDigits: 2}).format(n);
