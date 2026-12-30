import {useEffect, useMemo, useRef, useState} from 'react';
import {Ban, ChevronLeft, ChevronRight, Download, Search} from 'lucide-react';
import {balance, format, kindLabels, partyLabels, type Entry} from './ledger';
import {team, today, type Project} from './model';
import './finance-history.css';

type Props = {entries: Entry[]; projects: Project[]; onVoid: (entry: Entry) => void};
const perPage = 10;
const kinds = Object.keys(kindLabels) as Entry['kind'][];
const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
const dateFormat = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const timestamp = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Lima',
});
const monthName = (s: string) => monthFormat.format(new Date(s + '-01T00:00:00Z'));
const projectName = (names: Map<string, string>, entry: Entry) =>
  entry.projectId ? names.get(entry.projectId) || 'Proyecto no disponible' : 'General';

// Las hojas de cálculo pueden interpretar fórmulas incluso entre comillas.
function csvField(value: string) {
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
  const protect = /^[\s\p{Cf}]*[=+\-@]/u.test(text.normalize('NFKC'));
  return '"' + (protect ? "'" : '') + text.replaceAll('"', '""') + '"';
}
function exportCsv(entries: Entry[], names: Map<string, string>, month: string) {
  const rows = [
    [
      'Fecha',
      'Estado',
      'Proyecto',
      'Tipo',
      'Concepto',
      'Moneda',
      'Importe',
      'Cuenta',
      'Registrado por',
      'Registro',
      'Anulado por',
      'Anulación',
      'ID de movimiento',
      'ID de proyecto',
    ],
    ...entries.map((e) => [
      e.date,
      e.voidedAt ? 'Anulado' : 'Vigente',
      projectName(names, e),
      kindLabels[e.kind],
      e.note,
      e.currency,
      (e.cents / 100).toFixed(2),
      partyLabels[e.party],
      team[e.author],
      e.createdAt,
      e.voidedBy === null ? '' : team[e.voidedBy],
      e.voidedAt,
      e.id,
      e.projectId,
    ]),
  ];
  const csv = rows.map((row) => row.map(csvField).join(',')).join('\r\n');
  const link = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob(['\uFEFF', csv, '\r\n'], {type: 'text/csv;charset=utf-8'}),
  );
  try {
    link.href = url;
    link.download = 'SYNPLA-movimientos-' + (month || today()) + '.csv';
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function MonthSummary({rows, month}: {rows: Entry[]; month: string}) {
  const active = rows.filter((e) => !e.voidedAt);
  if (!active.length) return null;
  return (
    <div className="fh-summary">
      <h3>
        Resumen de {monthName(month)} <span>Movimientos vigentes del filtro</span>
      </h3>
      {[...new Set(active.map((e) => e.currency))].map((currency) => {
        const totals = balance(active.filter((e) => e.currency === currency));
        return (
          <dl key={currency}>
            <div>
              <dt>Ingresos y adelantos</dt>
              <dd>{format(totals.income + totals.advance, currency)}</dd>
            </div>
            <div>
              <dt>Devoluciones al cliente</dt>
              <dd>{format(totals.refund, currency)}</dd>
            </div>
            <div>
              <dt>Gastos</dt>
              <dd>{format(totals.expense, currency)}</dd>
            </div>
            <div>
              <dt>Pagos a socios</dt>
              <dd>{format(totals.payout, currency)}</dd>
            </div>
          </dl>
        );
      })}
    </div>
  );
}

export function FinanceHistory({entries, projects, onVoid}: Props) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [month, setMonth] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.title])), [projects]);
  const term = normalize(query);
  const months = useMemo(
    () =>
      [...new Set(entries.map((e) => e.date.slice(0, 7)).concat(month))]
        .filter(Boolean)
        .sort()
        .reverse(),
    [entries, month],
  );
  const rows = useMemo(
    () =>
      entries
        .filter(
          (e) =>
            (showVoided || !e.voidedAt) &&
            (!kind || kind === e.kind) &&
            (!month || e.date.startsWith(month + '-')) &&
            (!term ||
              normalize(
                [
                  e.note,
                  projectName(names, e),
                  team[e.author],
                  kindLabels[e.kind],
                  partyLabels[e.party],
                  e.voidedBy === null ? '' : team[e.voidedBy],
                ].join(' '),
              ).includes(term)),
        )
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.createdAt.localeCompare(a.createdAt) ||
            a.id.localeCompare(b.id),
        ),
    [entries, showVoided, kind, month, term, names],
  );
  useEffect(() => {
    setPage(0);
    setFailed(false);
  }, [term, kind, month, showVoided]);
  const count = rows.length;
  const pages = Math.ceil(count / perPage);
  const current = Math.max(0, Math.min(page, pages - 1));
  const start = current * perPage;
  const filtered = Boolean(term || kind || month || showVoided);
  function go(next: number) {
    setPage(next);
    heading.current?.focus({preventScroll: true});
    heading.current?.scrollIntoView({block: 'start'});
  }
  function reset() {
    setQuery('');
    setMonth('');
    setKind('');
    setShowVoided(false);
  }
  function download() {
    setFailed(false);
    try {
      exportCsv(rows, names, month);
    } catch {
      setFailed(true);
    }
  }
  return (
    <section className="surface fh" aria-labelledby="fh-heading">
      <header className="panel-heading">
        <h2 ref={heading} id="fh-heading" tabIndex={-1}>
          Historial de movimientos
        </h2>
        {!!entries.length && (
          <button
            type="button"
            className="btn"
            disabled={!count}
            onClick={download}
            title="Descargar todas las páginas del filtro actual"
          >
            <Download aria-hidden />
            Exportar CSV
          </button>
        )}
      </header>
      {!entries.length ? (
        <p className="fh-empty">Aún no hay movimientos para esta selección.</p>
      ) : (
        <>
          <div className="fh-tools">
            <label className="fh-search">
              <Search size={17} aria-hidden />
              <input
                type="search"
                value={query}
                placeholder="Concepto, proyecto o persona"
                aria-label="Buscar por concepto, proyecto, cuenta o autor"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              aria-label="Filtrar por tipo de movimiento"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">Todos los tipos</option>
              {kinds.map((k) => (
                <option value={k} key={k}>
                  {kindLabels[k]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por mes"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              <option value="">Todos los meses</option>
              {months.map((m) => (
                <option value={m} key={m}>
                  {monthName(m)}
                </option>
              ))}
            </select>
            <label className="fh-check">
              <input
                type="checkbox"
                checked={showVoided}
                onChange={(e) => setShowVoided(e.target.checked)}
              />
              Mostrar anulados
            </label>
            {filtered && (
              <button type="button" className="text-link" onClick={reset}>
                Limpiar filtros
              </button>
            )}
          </div>
          {failed && (
            <p role="alert" className="err">
              No se pudo descargar el CSV. Inténtalo de nuevo.
            </p>
          )}
          {month && <MonthSummary rows={rows} month={month} />}
          {!count ? (
            <div className="fh-empty" role="status">
              {filtered ? (
                'No hay movimientos que coincidan con los filtros.'
              ) : (
                <>
                  Todos los movimientos de esta selección están anulados.
                  <button type="button" className="text-link" onClick={() => setShowVoided(true)}>
                    Ver anulados
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <table className="fh-table" aria-label="Movimientos financieros">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Concepto y proyecto</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Importe</th>
                    <th scope="col" aria-label="Acciones y estado" />
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(start, start + perPage).map((e) => {
                    const date = dateFormat
                      .format(new Date(e.date + 'T00:00:00Z'))
                      .replace('.', '');
                    const project = projectName(names, e);
                    const amount = format(e.cents, e.currency);
                    return (
                      <tr key={e.id} className={e.voidedAt ? 'fh-void' : ''}>
                        <td className="fh-when">
                          <time dateTime={e.date}>{date}</time>
                          <small title={'Registro · ' + timestamp.format(new Date(e.createdAt))}>
                            Por {team[e.author]}
                          </small>
                        </td>
                        <td className="fh-note">
                          <strong>{e.note || project}</strong>
                          {e.note && <small>{project}</small>}
                        </td>
                        <td className="fh-kind">
                          <span data-kind={e.kind}>{kindLabels[e.kind]}</span>
                          <small>
                            {e.kind === 'expense' || e.kind === 'refund' ? 'Pagó ' : 'Recibió '}
                            {partyLabels[e.party]}
                          </small>
                        </td>
                        <td className="fh-amount">{amount}</td>
                        <td className="fh-action">
                          {e.voidedAt ? (
                            <>
                              <strong>
                                Anulado{e.voidedBy !== null && ' por ' + team[e.voidedBy]}
                              </strong>
                              <small>
                                <time dateTime={e.voidedAt}>
                                  {timestamp.format(new Date(e.voidedAt))}
                                </time>
                              </small>
                            </>
                          ) : (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              aria-label={
                                'Anular ' +
                                kindLabels[e.kind] +
                                ' de ' +
                                amount +
                                ' · ' +
                                (e.note || project) +
                                ' · ' +
                                date
                              }
                              onClick={() => onVoid(e)}
                            >
                              <Ban size={14} aria-hidden />
                              Anular
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <footer className="fh-foot">
                <span role="status">
                  {pages > 1 ? start + 1 + '–' + Math.min(start + perPage, count) + ' de ' : ''}
                  {count} {count === 1 ? 'movimiento' : 'movimientos'}
                </span>
                {pages > 1 && (
                  <nav aria-label="Páginas del historial">
                    <button
                      type="button"
                      className="icon"
                      aria-label="Página anterior"
                      disabled={current === 0}
                      onClick={() => go(current - 1)}
                    >
                      <ChevronLeft size={18} aria-hidden />
                    </button>
                    <span>
                      {current + 1} / {pages}
                    </span>
                    <button
                      type="button"
                      className="icon"
                      aria-label="Página siguiente"
                      disabled={current === pages - 1}
                      onClick={() => go(current + 1)}
                    >
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  </nav>
                )}
              </footer>
            </>
          )}
        </>
      )}
    </section>
  );
}
