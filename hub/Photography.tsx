import {useEffect, useRef, useState, type FormEvent} from 'react';
import {
  Aperture,
  CalendarDays,
  Camera,
  Check,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import {Dialog} from './Access';
import {api, ApiError, readable} from './api';
import {day, today, type StaffUser} from './model';
import './photography.css';

export type PhotoAssignment = {
  id: string;
  staffId: string;
  title: string;
  brief: string;
  due: string;
  status: 'pending' | 'active' | 'done';
  version: number;
};
export type PhotoData = {members: {id: string; name: string}[]; assignments: PhotoAssignment[]};
type Props = {
  member?: Omit<StaffUser, 'role'>;
  refresh: number;
  openAccess?: () => void;
};
type Status = PhotoAssignment['status'];
type Filter = Status | 'all';
const labels = {pending: 'Pendiente', active: 'En curso', done: 'Listo'};
const icons = {pending: CircleDashed, active: CircleDot, done: CircleCheck};
const filters = {all: 'Todos', pending: 'Pendientes', active: 'En curso', done: 'Listos'};
const clock = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
});

function Deadline({item, now}: {item: PhotoAssignment; now: string}) {
  const overdue = item.due && item.due < now && item.status !== 'done';
  const sameDay = item.due === now;
  const date =
    day(item.due) +
    (item.due && item.due.slice(0, 4) !== now.slice(0, 4) ? ' ' + item.due.slice(0, 4) : '');
  return (
    <span className="photo-date" data-late={!!overdue}>
      <CalendarDays size={15} aria-hidden />
      {!item.due ? (
        'Sin fecha'
      ) : (
        <time dateTime={item.due}>
          {overdue ? 'Venció el ' + date : sameDay ? 'Entrega hoy' : 'Entrega el ' + date}
        </time>
      )}
    </span>
  );
}

function Editor({
  initial,
  members,
  latest,
  reset,
  close,
  busy,
  error,
  save,
}: {
  initial: PhotoAssignment;
  members: PhotoData['members'];
  latest?: PhotoAssignment;
  reset: () => void;
  close: () => void;
  busy: boolean;
  error: string;
  save: (draft: PhotoAssignment) => void;
}) {
  const [item, setItem] = useState(initial);
  const outdated = latest && item.version !== latest.version;
  const revoked = !members.some((m) => m.id === item.staffId);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!outdated && !revoked && item.title.trim())
      save({...item, title: item.title.trim(), brief: item.brief.trim()});
  }
  return (
    <Dialog heading={item.version ? 'Editar encargo' : 'Nuevo encargo'} busy={busy} close={close}>
      <form className="client-form photo-editor" onSubmit={submit}>
        <fieldset disabled={busy}>
          <p className="full photo-note">
            <ShieldCheck size={18} aria-hidden />
            Comparte solo las instrucciones necesarias. Omite datos de clientes, importes y notas
            internas.
          </p>
          <label className="full">
            Título
            <input
              autoFocus
              required
              maxLength={100}
              pattern=".*\S.*"
              title="Escribe un título para el encargo"
              value={item.title}
              onChange={(e) => setItem({...item, title: e.target.value})}
              placeholder="Ej. Fotografiar 6 productos sobre fondo blanco"
            />
          </label>
          <label>
            Responsable
            <select
              required
              value={revoked ? '' : item.staffId}
              onChange={(e) => setItem({...item, staffId: e.target.value})}
            >
              <option value="" disabled>
                Selecciona a alguien
              </option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Fecha de entrega (opcional)
            <input
              type="date"
              min="0001-01-01"
              max="9999-12-31"
              value={item.due}
              onChange={(e) => setItem({...item, due: e.target.value})}
            />
          </label>
          <label className="full">
            Instrucciones (opcional)
            <textarea
              rows={4}
              maxLength={900}
              value={item.brief}
              onChange={(e) => setItem({...item, brief: e.target.value})}
              placeholder="Tomas, formatos y detalles de entrega"
            />
          </label>
          {!!item.version && (
            <label className="full">
              Estado
              <select
                value={item.status}
                onChange={(e) => setItem({...item, status: e.target.value as Status})}
              >
                {(Object.keys(labels) as Status[]).map((s) => (
                  <option key={s} value={s}>
                    {labels[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        {outdated ? (
          <div className="err" role="alert">
            El encargo cambió mientras lo editabas. Tu borrador sigue arriba.
            <p>
              Ahora figura «{latest.title}» · {labels[latest.status]} ·{' '}
              {members.find((m) => m.id === latest.staffId)?.name || 'Sin acceso'} ·{' '}
              {latest.due || 'Sin fecha'}
            </p>
            {latest.brief && <p>{latest.brief}</p>}
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setItem(latest);
                reset();
              }}
            >
              Descartar mi borrador y cargar los cambios
            </button>
          </div>
        ) : (
          error && (
            <p className="err" role="alert">
              {error}
            </p>
          )
        )}
        <div className="sheet-end">
          <button className="btn" type="button" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy || !!outdated || !members.length}>
            <Check aria-hidden />
            {busy ? 'Guardando…' : item.version ? 'Guardar cambios' : 'Asignar encargo'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export default function Photography({member, refresh, openAccess}: Props) {
  const [data, setData] = useState<PhotoData | null>(null);
  const [stamp, setStamp] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [editor, setEditor] = useState<PhotoAssignment | null>(null);
  const [writeError, setWriteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const focusAfterSave = useRef<string>('');
  const retry = () => setRevision((v) => v + 1);
  const staffId = member?.id;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api<PhotoData>('staff')
      .then((result) => {
        if (cancelled) return;
        if (
          staffId &&
          (result.members.length || result.assignments.some((a) => a.staffId !== staffId))
        ) {
          setData(null);
          location.reload();
          return;
        }
        setData(result);
        setStamp(clock.format(new Date()));
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setData(null);
          setEditor(null);
          if (e.status === 401) location.reload();
        }
        setError(readable(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [staffId, refresh, revision]);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(''), 4000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    if (!data || loading || !focusAfterSave.current) return;
    const row = document.getElementById('photo-' + focusAfterSave.current);
    const target = row || list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    target?.focus();
    focusAfterSave.current = '';
  }, [data, loading]);
  function edit(item: PhotoAssignment | null) {
    setEditor(item);
    setWriteError('');
  }
  async function save(item: PhotoAssignment) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setWriteError('');
    setMessage('');
    const {id, status, version} = item;
    try {
      if (member) await api('staff', 'PATCH', {id, version, status});
      else await api('staff', 'POST', item);
      edit(null);
      setMessage(
        !version
          ? 'Encargo asignado.'
          : member
            ? 'Estado actualizado a «' + labels[status] + '».'
            : 'Encargo actualizado.',
      );
      if (!version) setFilter('all');
      if (member || !version || (filter !== 'all' && status !== filter))
        focusAfterSave.current = id;
      retry();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) location.reload();
      if (e instanceof ApiError && (e.status === 409 || e.status === 403)) {
        retry();
        setWriteError(
          'El encargo o su asignación cambió. Revisa la última versión antes de continuar.',
        );
      } else setWriteError(readable(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const members = data?.members || [];
  const items = data?.assignments || [];
  const results = items.filter((item) => filter === 'all' || item.status === filter);
  const now = today();
  const needsAccess = !member && !members.length;
  return (
    <section className="photo" aria-labelledby="photo-heading">
      <header className="page-title">
        <div>
          <h1 id="photo-heading">{member ? 'Mis encargos' : 'Fotografía'}</h1>
          <p className="date" role="status">
            {member ? 'Fotografía' : 'Encargos del equipo'} ·{' '}
            {loading
              ? data
                ? 'Actualizando…'
                : 'Cargando…'
              : stamp
                ? 'Actualizado ' + stamp + ' (Lima)'
                : 'Sin conexión'}
          </p>
        </div>
        {!member && !!members.length && (
          <button
            className="btn primary"
            onClick={() =>
              edit({
                id: crypto.randomUUID(),
                version: 0,
                staffId: members.length === 1 ? members[0].id : '',
                title: '',
                brief: '',
                due: '',
                status: 'pending',
              })
            }
          >
            <Plus aria-hidden />
            Nuevo encargo
          </button>
        )}
      </header>
      {error && (
        <div role="alert" className="err">
          {error} {data && 'Se muestran los últimos datos disponibles.'}
          <button className="text-link" onClick={retry}>
            Reintentar
          </button>
        </div>
      )}
      {!editor && writeError && (
        <div className="err" role="alert">
          {writeError}
        </div>
      )}
      {data && needsAccess && (
        <div className="surface empty-agenda">
          <Camera className="cal" aria-hidden />
          <h2>Falta dar acceso a Fotografía</h2>
          <p>
            Pide al fotógrafo que entre al Hub con Google y solicite acceso a Fotografía.{' '}
            {openAccess
              ? 'Verifica su correo antes de aprobar la solicitud en Accesos del equipo.'
              : 'El administrador podrá aprobar la solicitud en Accesos del equipo.'}
          </p>
          {openAccess && (
            <button className="btn primary" onClick={openAccess}>
              <UsersRound aria-hidden />
              Accesos del equipo
            </button>
          )}
        </div>
      )}
      {data && !needsAccess && !items.length && (
        <div className="surface empty-agenda">
          <Aperture className="cal" aria-hidden />
          <h2>{member ? 'Aún no tienes encargos' : 'Aún no hay encargos'}</h2>
          <p>
            {member
              ? 'Cuando el equipo te asigne un trabajo, verás aquí las instrucciones y podrás actualizar el avance.'
              : 'Usa «Nuevo encargo» para asignar una sesión, indicar las tomas que necesitas y acordar una entrega.'}
          </p>
        </div>
      )}
      {!!items.length && (
        <div className="surface photo-list">
          <div
            className="photo-filters"
            role="group"
            aria-label="Filtrar encargos por estado"
            ref={list}
          >
            {(Object.keys(filters) as Filter[]).map((key) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {filters[key]}{' '}
                <span>
                  {key === 'all' ? items.length : items.filter((a) => a.status === key).length}
                </span>
              </button>
            ))}
          </div>
          {!results.length && (
            <div className="empty-agenda">
              <h2>Sin encargos en este estado</h2>
              <button className="text-link" onClick={() => setFilter('all')}>
                Ver todos
              </button>
            </div>
          )}
          {results.map((item) => {
            const {id, status} = item;
            const Icon = icons[status];
            return (
              <article key={id} className="photo-item" aria-labelledby={'photo-' + id}>
                <div>
                  <div className="photo-meta">
                    <span className="photo-state" data-status={status}>
                      <Icon size={14} aria-hidden />
                      {labels[status]}
                    </span>
                    {!member && (
                      <strong>
                        {members.find((m) => m.id === item.staffId)?.name || 'Sin acceso'}
                      </strong>
                    )}
                    <Deadline item={item} now={now} />
                  </div>
                  <h2 id={'photo-' + id} tabIndex={-1}>
                    {item.title}
                  </h2>
                  {item.brief && <p>{item.brief}</p>}
                </div>
                <div className="photo-actions">
                  {member ? (
                    <>
                      {status !== 'done' && (
                        <button
                          className="btn primary"
                          disabled={busy || loading}
                          onClick={() =>
                            void save({...item, status: status === 'pending' ? 'active' : 'done'})
                          }
                        >
                          {status === 'pending' ? (
                            <>
                              <Play aria-hidden />
                              Empezar
                            </>
                          ) : (
                            <>
                              <Check aria-hidden />
                              Marcar como listo
                            </>
                          )}
                        </button>
                      )}
                      {status !== 'pending' && (
                        <button
                          className={status === 'done' ? 'btn' : 'text-link'}
                          disabled={busy || loading}
                          onClick={() =>
                            void save({...item, status: status === 'active' ? 'pending' : 'active'})
                          }
                        >
                          <RotateCcw size={14} aria-hidden />
                          {status === 'done' ? 'Reabrir' : 'Volver a pendientes'}
                        </button>
                      )}
                    </>
                  ) : (
                    !needsAccess && (
                      <button className="btn" onClick={() => edit(item)}>
                        <Pencil aria-hidden />
                        Editar
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {editor && (
        <Editor
          initial={editor}
          members={members}
          latest={items.find((a) => a.id === editor.id)}
          reset={() => setWriteError('')}
          close={() => edit(null)}
          busy={busy}
          save={save}
          error={writeError}
        />
      )}
      {message && (
        <div className="toast" role="status">
          <Check size={18} aria-hidden />
          {message}
        </div>
      )}
    </section>
  );
}
