import {useEffect, useRef, useState, type DragEvent} from 'react';
import {
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleX,
  CornerDownRight,
  GripVertical,
  MessageCircle,
  Plus,
  Search,
  Wallet,
} from 'lucide-react';
import {day, keys, openClient, stages, team, today, type Client, type Stage} from './model';
import './board.css';

type Props = {
  clients: Client[];
  open: (id: string, stage?: Stage) => void;
  move: (client: Client, stage: Stage) => Promise<void>;
};

const active = keys.filter((stage) => stage !== 'won' && stage !== 'lost');
const closed = keys.filter((stage) => stage === 'won' || stage === 'lost');
const labels: Record<Stage, string> = {
  new: 'Nuevo',
  contacted: 'Contactado',
  quoted: 'Cotizado',
  negotiation: 'En negociación',
  won: 'Ganado',
  lost: 'Perdido',
};
const empty: Record<Stage, string> = {
  new: 'Sin clientes nuevos',
  contacted: 'Sin contactos iniciados',
  quoted: 'Sin clientes cotizados',
  negotiation: 'Sin negociaciones en curso',
  won: 'Sin clientes ganados',
  lost: 'Sin clientes perdidos',
};
const normalized = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const localDate = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Lima',
});

function ClientDate({client, now}: {client: Client; now: string}) {
  const due = openClient(client) && client.followUp;
  if (due) {
    const overdue = due < now;
    const label = overdue ? 'Venció ' + day(due) : due === now ? 'Hoy' : day(due);
    return (
      <time
        className={'bd-date' + (overdue ? ' bd-past' : due === now ? ' bd-today' : '')}
        dateTime={due}
        title={'Seguimiento · ' + due}
        aria-label={'Seguimiento · ' + label}
      >
        <CalendarDays size={13} aria-hidden />
        {label}
      </time>
    );
  }
  const created = new Date(client.createdAt);
  if (isNaN(created.getTime())) return null;
  return (
    <time className="bd-date" dateTime={client.createdAt}>
      <CalendarDays size={13} aria-hidden />
      Alta {localDate.format(created).replace('.', '')}
    </time>
  );
}

export default function Board({clients, open, move}: Props) {
  const [search, setSearch] = useState('');
  const [advisor, setAdvisor] = useState('');
  const [archived, setArchived] = useState(false);
  const [dragging, setDragging] = useState<Client | null>(null);
  const [target, setTarget] = useState<Stage | null>(null);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const pending = useRef(false);
  const stageControls = useRef(new Map<string, HTMLSelectElement>());
  const switchGroup = useRef<HTMLButtonElement>(null);
  const restore = useRef('');
  useEffect(() => {
    if (saving || !restore.current) return;
    const control = stageControls.current.get(restore.current) ?? switchGroup.current;
    control?.focus();
    restore.current = '';
  }, [saving, clients]);

  const term = normalized(search);
  const phoneTerm = /^[+\d\s().-]+$/.test(term) ? term.replace(/[\s().-]/g, '') : '';
  const now = today();
  const filtered = clients.filter(
    (c) =>
      (advisor === '' || String(c.advisor) === advisor) &&
      (!term ||
        normalized([c.name, c.service, c.nextAction, c.phone].join(' ')).includes(term) ||
        (phoneTerm && c.phone.includes(phoneTerm))),
  );
  const activeCount = filtered.filter(openClient).length;
  const closedCount = filtered.length - activeCount;
  const group = archived ? closed : active;
  const hasRows = archived ? closedCount : activeCount;
  const hasFilter = Boolean(term || advisor);
  const noResults = !hasRows && (hasFilter || archived || closedCount > 0);

  async function changeStage(client: Client, stage: Stage, fromSelector = false) {
    if (pending.current || client.stage === stage) return;
    pending.current = true;
    if (fromSelector) restore.current = client.id;
    setError('');
    setSaving(client.id);
    try {
      await move(client, stage);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cambiar la etapa. Vuelve a intentarlo.',
      );
    } finally {
      pending.current = false;
      setSaving('');
    }
  }
  function beginDrag(event: DragEvent, client: Client) {
    if (pending.current || event.target !== event.currentTarget) {
      event.preventDefault();
      return;
    }
    // El navegador solo necesita una marca para iniciar el arrastre. Los datos quedan en React.
    event.dataTransfer.setData('application/x-synpla-client', 'move');
    event.dataTransfer.effectAllowed = 'move';
    setDragging(client);
  }
  function endDrag() {
    setDragging(null);
    setTarget(null);
  }
  function destination(stage: Stage) {
    return {
      onDragOver(event: DragEvent) {
        if (!dragging || dragging.stage === stage) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (target !== stage) setTarget(stage);
      },
      onDragLeave(event: DragEvent) {
        if (
          target === stage &&
          !(
            event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
          )
        )
          setTarget(null);
      },
      onDrop(event: DragEvent) {
        if (!dragging) return;
        event.preventDefault();
        endDrag();
        void changeStage(dragging, stage);
      },
    };
  }

  return (
    <>
      <section className="bd-board" aria-labelledby="bd-heading">
        <header className="bd-head">
          <h1 id="bd-heading">Clientes</h1>
          <button className="bd-primary" onClick={() => open('')}>
            <Plus size={18} aria-hidden />
            Nuevo cliente
          </button>
        </header>
        <div className="bd-tools">
          <label className="bd-search">
            <Search size={17} aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar cliente, servicio o teléfono"
              aria-label="Buscar cliente, servicio, teléfono o próxima acción"
            />
          </label>
          <select
            className="bd-advisor"
            aria-label="Filtrar por asesor"
            value={advisor}
            onChange={(event) => setAdvisor(event.target.value)}
          >
            <option value="">Todos los asesores</option>
            {team.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <div className="bd-groups" role="group" aria-label="Grupo de clientes">
            <button
              aria-pressed={!archived}
              ref={archived ? switchGroup : null}
              onClick={() => setArchived(false)}
            >
              Activos <span>{activeCount}</span>
            </button>
            <button
              aria-pressed={archived}
              ref={archived ? null : switchGroup}
              onClick={() => setArchived(true)}
            >
              Cerrados <span>{closedCount}</span>
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="bd-alert">
            {error}
          </p>
        )}
        {noResults ? (
          <div className="bd-empty">
            <h2 role="status">
              {hasFilter
                ? 'Sin coincidencias en este grupo'
                : archived
                  ? 'Aún no hay clientes cerrados'
                  : 'No hay clientes activos'}
            </h2>
            {filtered.length > 0 && (
              <button onClick={() => setArchived(!archived)}>
                {archived ? 'Ver activos' : 'Ver cerrados'}
              </button>
            )}
            {hasFilter && (
              <button
                onClick={() => {
                  setAdvisor('');
                  setSearch('');
                }}
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          <div className={'bd-lanes' + (archived ? ' bd-closed' : '')}>
            {group.map((stage) => {
              const members = filtered.filter((c) => c.stage === stage);
              return (
                <section
                  key={stage}
                  aria-labelledby={'bd-' + stage}
                  {...destination(stage)}
                  className={'bd-lane bd-' + stage + (target === stage ? ' bd-over' : '')}
                >
                  <header>
                    <h2 id={'bd-' + stage}>
                      {stages[stage]} <span>{members.length}</span>
                    </h2>
                    {!archived && (
                      <button
                        className="bd-add"
                        title={'Añadir en ' + stages[stage]}
                        aria-label={'Añadir cliente en ' + stages[stage]}
                        onClick={() => open('', stage)}
                      >
                        <Plus size={17} aria-hidden />
                      </button>
                    )}
                  </header>
                  {!members.length && (
                    <p className="bd-none">{dragging ? 'Soltar aquí' : empty[stage]}</p>
                  )}
                  {members.map((client) => {
                    const name = team[client.advisor];
                    const next = !archived && client.nextAction;
                    return (
                      <article
                        key={client.id}
                        draggable={!saving}
                        aria-busy={saving === client.id}
                        onDragStart={(event) => beginDrag(event, client)}
                        onDragEnd={endDrag}
                        className={'bd-card' + (dragging?.id === client.id ? ' bd-moving' : '')}
                      >
                        <GripVertical className="bd-grip" size={16} aria-hidden />
                        <button
                          className="bd-details"
                          onClick={() => open(client.id)}
                          disabled={saving === client.id}
                          aria-label={'Ver cliente ' + client.name}
                          title={client.name}
                        >
                          <strong>{client.name}</strong>
                          {client.service && (
                            <span className="bd-service" title={client.service}>
                              {client.service}
                            </span>
                          )}
                          {(next || client.budget) && (
                            <span className="bd-next" title={next || client.budget}>
                              {next ? (
                                <CornerDownRight size={14} aria-hidden />
                              ) : (
                                <Wallet size={14} aria-hidden />
                              )}
                              <span>{next || client.budget}</span>
                            </span>
                          )}
                        </button>
                        <div className="bd-meta">
                          <span className="bd-person" title={'Asesor · ' + name}>
                            <span className={'bd-avatar bd-person-' + client.advisor} aria-hidden>
                              {name[0]}
                            </span>
                            {name}
                          </span>
                          <ClientDate client={client} now={now} />
                        </div>
                        <footer>
                          <label className="bd-picker">
                            <select
                              ref={(el) => {
                                if (el) stageControls.current.set(client.id, el);
                                else stageControls.current.delete(client.id);
                              }}
                              aria-label={'Etapa de ' + client.name}
                              disabled={Boolean(saving)}
                              value={stage}
                              onChange={(e) =>
                                void changeStage(client, e.target.value as Stage, true)
                              }
                            >
                              {keys.map((s) => (
                                <option key={s} value={s}>
                                  {labels[s]}
                                </option>
                              ))}
                            </select>
                            <ChevronDown size={14} aria-hidden />
                          </label>
                          {client.phone && (
                            <a
                              className="bd-chat"
                              href={'https://wa.me/' + client.phone.replace(/\D/g, '')}
                              aria-label={'Abrir WhatsApp de ' + client.name}
                              title="Abrir WhatsApp"
                              draggable={false}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <MessageCircle size={17} aria-hidden />
                            </a>
                          )}
                        </footer>
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </section>
      {dragging && (
        <div className="bd-targets">
          {(archived ? active : closed).map((stage) => (
            <div
              key={stage}
              {...destination(stage)}
              className={'bd-target bd-' + stage + (target === stage ? ' bd-over' : '')}
            >
              {stage === 'won' ? (
                <CircleCheck size={17} aria-hidden />
              ) : (
                stage === 'lost' && <CircleX size={17} aria-hidden />
              )}
              {labels[stage]}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
