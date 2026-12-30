import {useEffect, useRef, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ChartNoAxesCombined,
  FolderKanban,
  Landmark,
  Plus,
  SlidersHorizontal,
  Wallet,
  TriangleAlert,
} from 'lucide-react';
import {api, ApiError, readable} from './api';
import type {Data} from './model';
import {
  balance,
  format,
  fundBalance,
  initialPlan,
  partners,
  partyLabels,
  pct,
  settlement,
  type Currency,
  type Entry,
  type FinanceRequest,
  type Ledger,
  type Member,
} from './ledger';
import {FinanceDialog, type FinanceModal, type ProjectAccount} from './FinanceDialogs';
import {FinanceHistory} from './FinanceHistory';
import './finance.css';

type Props = Data & {
  scope: string;
  setScope: (scope: string) => void;
  notify: (s: string) => void;
  goProjects: () => void;
};
const flags: Currency[] = ['PEN', 'USD'];
function Totals({entries, currency}: {entries: Entry[]; currency: Currency}) {
  const b = balance(entries);
  const amount = (n: number) => format(n, currency);
  const boxes = [
    {
      label: 'Cobrado neto',
      number: b.net,
      desc: 'Adelantos incluidos · ' + amount(b.advance),
      icon: ArrowDownLeft,
    },
    {
      label: 'Gastos',
      number: b.expense,
      desc: 'De socios · ' + amount(b.personal.ian + b.personal.dario),
      icon: ArrowUpRight,
    },
    {label: 'Resultado', number: b.result, desc: 'Cobrado menos gastos', icon: ChartNoAxesCombined},
    {
      label: 'Caja de SYNPLA',
      number: b.cash,
      desc: 'Pagos a socios · ' + amount(b.payout),
      icon: Wallet,
    },
  ];
  return (
    <div className="fin-totals">
      {boxes.map(({label, number, desc, icon: Icon}) => (
        <div className="surface fin-total" key={label}>
          <h3>
            <Icon aria-hidden />
            {label}
          </h3>
          <strong className={number < 0 ? 'fin-negative' : ''}>{amount(number)}</strong>
          <span>{desc}</span>
        </div>
      ))}
    </div>
  );
}
function ProjectBreakdown({
  account,
  entries,
  edit,
  pay,
}: {
  account: ProjectAccount;
  entries: Entry[];
  edit: () => void;
  pay: (member: Member) => void;
}) {
  const {plan, source} = account;
  const b = settlement(entries, plan);
  const fmt = (n: number) => format(n, plan.currency);
  const target = plan.budget;
  const over = b.receivable !== null && b.receivable < 0;
  const sourceChanged =
    source && (Math.round(source.amount * 100) !== target || source.currency !== plan.currency);
  const totalDue = partners.reduce((n, key) => n + Math.max(0, b[key].due ?? 0), 0);
  return (
    <div className="fin-project">
      <section className="surface fin-contract">
        <header>
          <h2>Cobros del proyecto</h2>
          <button className="text-link" onClick={edit}>
            <SlidersHorizontal size={15} />
            Editar acuerdo
          </button>
        </header>
        <div className="fin-track-head">
          <span>{target === null ? 'Cobrado neto' : over ? 'Cobrado de más' : 'Por cobrar'}</span>
          <strong>{fmt(b.receivable === null ? b.net : Math.abs(b.receivable))}</strong>
        </div>
        {target !== null && target > 0 && (
          <progress
            value={Math.max(0, Math.min(target, b.net))}
            max={target}
            aria-label="Progreso de cobro"
          />
        )}
        <dl>
          <div>
            <dt>Importe acordado</dt>
            <dd>{target === null ? 'Sin definir' : fmt(target)}</dd>
          </div>
          <div>
            <dt>Adelantos</dt>
            <dd>{fmt(b.advance)}</dd>
          </div>
          <div>
            <dt>Otros cobros</dt>
            <dd>{fmt(b.income)}</dd>
          </div>
          <div>
            <dt>Devuelto al cliente</dt>
            <dd>{fmt(b.refund)}</dd>
          </div>
        </dl>
        {sourceChanged && (
          <p className="fin-warning">
            La cotización {source.number} tiene otro importe o moneda. Revisa el acuerdo.
          </p>
        )}
      </section>
      <section className="surface fin-team">
        <header>
          <h2>Reparto del proyecto</h2>
          <button className="text-link" onClick={edit}>
            <SlidersHorizontal size={15} />
            Editar reparto
          </button>
        </header>
        <div className="fin-team-grid">
          {partners.map((key) => {
            const person = b[key],
              base = plan.darioBps;
            const part =
              base === null || plan.companyBps === null
                ? 'Por definir'
                : pct(key === 'dario' ? base : 10000 - base - plan.companyBps);
            const excess = person.due !== null && person.due < 0;
            return (
              <article key={key}>
                <h3>
                  <b>{partyLabels[key].charAt(0)}</b>
                  {partyLabels[key]}
                  <span>{part}</span>
                </h3>
                <dl>
                  <div>
                    <dt>Ganancia</dt>
                    <dd>{person.split === null ? '—' : fmt(person.split)}</dd>
                  </div>
                  <div>
                    <dt>Gastos a reembolsar</dt>
                    <dd>{fmt(person.costs)}</dd>
                  </div>
                  <div>
                    <dt>Ya pagado</dt>
                    <dd>{fmt(person.paid)}</dd>
                  </div>
                  <div className={excess ? 'fin-excess' : 'fin-due'}>
                    <dt>{excess ? 'Pagado de más' : 'Por pagar'}</dt>
                    <dd>{person.due === null ? '—' : fmt(Math.abs(person.due))}</dd>
                  </div>
                </dl>
                <button className="text-link" onClick={() => pay(key)}>
                  Registrar pago
                  <ChevronRight size={15} />
                </button>
              </article>
            );
          })}
        </div>
        <div className="fin-contribution">
          <Landmark size={20} />
          <div>
            <strong>Fondo SYNPLA {plan.companyBps !== null && ' · ' + pct(plan.companyBps)}</strong>
            <small>Para herramientas y activos de la empresa</small>
          </div>
          <b>{b.reserve === null ? 'Por definir' : fmt(b.reserve)}</b>
        </div>
        {b.ian.projected !== null &&
          b.dario.projected !== null &&
          b.projectedReserve !== null &&
          b.receivable !== null &&
          b.receivable > 0 && (
            <div className="fin-projected">
              <strong>Reparto total si se cobra el acuerdo completo</strong>
              <div>
                <span>Darío · {fmt(b.dario.projected)}</span>
                <span>Ian · {fmt(b.ian.projected)}</span>
                <span>SYNPLA · {fmt(b.projectedReserve)}</span>
              </div>
              <small>Estimación con los gastos actuales. No se suma al saldo por pagar.</small>
            </div>
          )}
        {b.result < 0 || b.cash < totalDue ? (
          <p className="fin-warning">
            La caja del proyecto no cubre todos los gastos o saldos pendientes. Solo se reparte un
            resultado positivo.
          </p>
        ) : (
          <p className="fin-note">
            {plan.darioBps === null
              ? 'Define los porcentajes para calcular el reparto.'
              : 'El saldo de cada socio suma su parte y los gastos de su bolsillo, y descuenta los pagos que ya recibió.'}
          </p>
        )}
      </section>
    </div>
  );
}

export default function Finance({
  projects,
  quotes,
  clients,
  scope,
  setScope,
  notify,
  goProjects,
}: Props) {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [filter, changeCurrency] = useState<Currency>('PEN');
  const [modal, open] = useState<FinanceModal | null>(null);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const writing = useRef(false);
  function expired(error: unknown) {
    if (error instanceof ApiError && error.status === 401) location.reload();
  }
  async function refresh() {
    if (writing.current) return;
    const step = ++sequence.current;
    try {
      const next = await api<Ledger>('finance');
      if (step === sequence.current) {
        setLedger(next);
        setError('');
      }
    } catch (err) {
      expired(err);
      if (step === sequence.current) setError(readable(err));
    }
  }
  // El botón Actualizar y el refresco periódico ya renuevan projects en el contenedor.
  useEffect(() => {
    void refresh();
    return () => {
      if (!writing.current) sequence.current++;
    };
  }, [projects]);
  async function save(request: FinanceRequest) {
    if (writing.current) throw Error('Espera a que termine el guardado.');
    writing.current = true;
    const step = ++sequence.current;
    try {
      const result = await api<Ledger>('finance', 'POST', request);
      if (step === sequence.current) {
        setLedger(result);
        setError('');
        if (request.kind !== 'void') {
          changeCurrency(request.item.currency);
          if (request.kind === 'entry')
            setScope(request.item.projectId || (scope === '' ? '' : '*'));
        }
        notify(
          request.kind === 'plan'
            ? 'Acuerdo guardado'
            : request.kind === 'entry'
              ? 'Movimiento registrado'
              : 'Movimiento anulado',
        );
      }
    } catch (err) {
      expired(err);
      if (err instanceof ApiError && err.status === 409)
        setError('Los datos cambiaron. Actualiza Finanzas antes de continuar.');
      throw err;
    } finally {
      writing.current = false;
    }
  }
  const plans = new Map(ledger?.plans.map((p) => [p.projectId, p]));
  const sources = new Map(quotes.map((q) => [q.id, q]));
  const clientsById = new Map(clients.map((c) => [c.id, c.name]));
  const accounts = projects.map((project) => {
    const source = sources.get(project.quoteId);
    return {
      project,
      client: clientsById.get(project.clientId) || '',
      source,
      plan: plans.get(project.id) ?? initialPlan(project, source),
    };
  });
  const account = accounts.find((a) => a.project.id === scope);
  const unit = account?.plan.currency ?? filter;
  const isAll = scope === '*' || (!account && !!scope);
  const rows =
    ledger?.entries.filter((e) => e.currency === unit && (isAll || e.projectId === scope)) ?? [];
  const listed = accounts.filter((a) => a.plan.currency === unit);
  const byProject = new Map<string, Entry[]>();
  for (const row of rows) {
    const group = byProject.get(row.projectId) ?? [];
    group.push(row);
    byProject.set(row.projectId, group);
  }
  const overview = isAll
    ? listed.map((a) => ({a, sums: settlement(byProject.get(a.project.id) ?? [], a.plan)}))
    : [];
  const {assigned, general, deficit, owed, pending, cash, available} = fundBalance(
    rows,
    overview.map((o) => o.sums),
  );
  const select = (value: string) => {
    changeCurrency(accounts.find((a) => a.project.id === value)?.plan.currency ?? unit);
    setScope(value);
  };
  const edit = (a: ProjectAccount) => open({type: 'plan', account: a});
  return (
    <section className="finances" aria-labelledby="fin-title">
      <header className="page-title">
        <div>
          <h1 id="fin-title">Finanzas</h1>
          <p>
            {account
              ? account.client + (account.source ? ' · ' + account.source.number : '')
              : isAll
                ? 'Cobros, gastos y reparto por proyecto'
                : 'Movimientos sin proyecto asignado'}
          </p>
        </div>
        <button
          className="btn primary"
          disabled={!ledger}
          onClick={() => open({type: 'entry', scope: projects.length ? scope : '', kind: 'income'})}
        >
          <Plus />
          Registrar movimiento
        </button>
      </header>
      {error && (
        <p className="err" role="alert">
          {error}{' '}
          <button className="text-link" onClick={() => void refresh()}>
            Actualizar
          </button>
        </p>
      )}
      {!ledger && !error && <p role="status">Cargando los movimientos…</p>}
      {ledger && (
        <>
          <div className="fin-toolbar">
            <label>
              <FolderKanban size={18} />
              <select
                aria-label="Ver finanzas de"
                value={isAll ? '*' : scope}
                onChange={(e) => select(e.target.value)}
              >
                <option value="*">Todo SYNPLA</option>
                <option value="">Solo movimientos generales</option>
                {accounts.map((a) => (
                  <option key={a.project.id} value={a.project.id}>
                    {a.project.title} · {a.client} ({a.plan.currency})
                  </option>
                ))}
              </select>
            </label>
            {account ? (
              <button className="text-link" onClick={() => select('*')}>
                Ver todo SYNPLA
              </button>
            ) : (
              <div className="fin-currencies" role="group" aria-label="Moneda del balance">
                {flags.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={unit === c}
                    onClick={() => changeCurrency(c)}
                  >
                    {c === 'PEN' ? 'S/' : 'US$'} {c}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Totals entries={rows} currency={unit} />
          {isAll && (
            <section className="surface fin-fund">
              <div className="fin-fund-main">
                <Landmark size={22} />
                <div>
                  <h2>Fondo SYNPLA</h2>
                  <span>
                    {available < 0 ? 'Faltante' : 'Disponible para activos y herramientas'}
                  </span>
                </div>
                <strong className={available < 0 ? 'fin-excess' : ''}>
                  {format(Math.abs(available), unit)}
                </strong>
              </div>
              <dl>
                <div>
                  <dt>Aportes de proyectos</dt>
                  <dd>{format(assigned, unit)}</dd>
                </div>
                <div>
                  <dt>Ingresos generales</dt>
                  <dd>{format(general.net, unit)}</dd>
                </div>
                <div>
                  <dt>Gastos generales</dt>
                  <dd>{format(general.expense, unit)}</dd>
                </div>
                {deficit > 0 && (
                  <div>
                    <dt>Déficit de proyectos</dt>
                    <dd>{format(deficit, unit)}</dd>
                  </div>
                )}
                <div>
                  <dt>Por pagar a socios</dt>
                  <dd>{format(owed, unit)}</dd>
                </div>
              </dl>
              <div className="fin-fund-end">
                <p>
                  El fondo forma parte de la caja. Se reservan los saldos de los socios y se
                  descuentan los déficits.
                  {pending > 0 ? ' Quedan ' + format(pending, unit) + ' sin reparto definido.' : ''}
                </p>
                <button
                  className="text-link"
                  onClick={() => open({type: 'entry', scope: '', kind: 'expense'})}
                >
                  <Plus size={16} />
                  Gasto general
                </button>
              </div>
            </section>
          )}
          {isAll && owed > 0 && owed > cash && (
            <div className="fin-warning">
              <TriangleAlert size={18} />
              <span>
                Los saldos a favor de los socios suman {format(owed, unit)}. En la caja de SYNPLA
                faltan {format(owed - cash, unit)} para cubrirlos. Revisa los gastos generales y los
                pagos en exceso.
              </span>
            </div>
          )}
          {isAll && (
            <section className="surface fin-projects">
              <div className="panel-heading">
                <h2>Reparto por proyecto</h2>
                <button className="text-link" onClick={goProjects}>
                  Ver proyectos <ArrowUpRight size={16} />
                </button>
              </div>
              {listed.length ? (
                <>
                  <div className="fin-row fin-captions">
                    <span>Proyecto</span>
                    <span>Por cobrar</span>
                    <span>Resultado</span>
                    <span>Para Darío</span>
                    <span>Para Ian</span>
                    <span>Fondo SYNPLA</span>
                    <span />
                  </div>
                  {overview.map(({a, sums}) => {
                    const show = (n: number | null) => (n === null ? '—' : format(n, unit));
                    const ready = !!a.plan.version;
                    return (
                      <button
                        key={a.project.id}
                        className="fin-row"
                        onClick={() => select(a.project.id)}
                      >
                        <span className="fin-title">
                          <strong>{a.project.title}</strong>
                          <small>
                            {a.client}
                            {ready ? '' : ' · Configurar acuerdo'}
                          </small>
                        </span>
                        <span data-label="Por cobrar">{show(sums.receivable)}</span>
                        <span data-label="Resultado">{show(sums.result)}</span>
                        <span data-label="Para Darío">{ready ? show(sums.dario.due) : '—'}</span>
                        <span data-label="Para Ian">{ready ? show(sums.ian.due) : '—'}</span>
                        <span data-label="Fondo SYNPLA">{ready ? show(sums.reserve) : '—'}</span>
                        <ChevronRight size={17} />
                      </button>
                    );
                  })}
                  <p className="fin-explain">
                    Los saldos incluyen reembolsos y descuentan pagos ya registrados. Los importes
                    negativos indican un exceso de cobro o pago. Los movimientos generales quedan
                    fuera de cada reparto.
                  </p>
                </>
              ) : (
                <div className="fin-empty">
                  <Landmark size={29} />
                  <div>
                    <h3>
                      {projects.length
                        ? 'Sin proyectos en ' + unit
                        : 'Añade un proyecto para calcular el reparto'}
                    </h3>
                    <p>
                      {projects.length
                        ? 'Cambia la moneda para revisar los demás proyectos.'
                        : 'Crea un proyecto o acepta una cotización. Ya puedes registrar los ingresos y gastos generales de SYNPLA.'}
                    </p>
                  </div>
                  <button
                    className="btn"
                    onClick={
                      projects.length
                        ? () => changeCurrency(unit === 'PEN' ? 'USD' : 'PEN')
                        : goProjects
                    }
                  >
                    {projects.length ? 'Cambiar moneda' : 'Ir a proyectos'}
                  </button>
                </div>
              )}
            </section>
          )}
          {account &&
            (account.plan.version ? (
              <ProjectBreakdown
                account={account}
                entries={rows}
                edit={() => edit(account)}
                pay={(member) => open({type: 'entry', scope, kind: 'payout', member})}
              />
            ) : (
              <div className="surface fin-empty">
                <SlidersHorizontal size={26} />
                <div>
                  <h2>Configura el acuerdo</h2>
                  <p>
                    {account.source
                      ? 'Importe de ' +
                        account.source.number +
                        ' · ' +
                        format(Math.round(account.source.amount * 100), account.source.currency) +
                        '. '
                      : ''}
                    Confirma el importe y el reparto entre Darío, Ian y el fondo de SYNPLA antes de
                    registrar el primer movimiento.
                  </p>
                </div>
                <button onClick={() => edit(account)} className="btn">
                  Configurar reparto
                </button>
              </div>
            ))}
          <FinanceHistory
            key={scope + '-' + unit}
            entries={rows}
            projects={projects}
            onVoid={(entry) => open({type: 'void', entry})}
          />
          {modal && (
            <FinanceDialog
              modal={modal}
              entries={ledger.entries}
              currency={unit}
              accounts={accounts}
              close={() => open(null)}
              save={save}
            />
          )}
        </>
      )}
    </section>
  );
}
