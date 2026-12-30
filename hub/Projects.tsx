import {useEffect, useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  FolderKanban,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  ListChecks,
  Pencil,
  Plus,
  RotateCw,
  Save,
  Search,
  Trash2,
  UserPlus,
  Workflow,
} from 'lucide-react';
import {Dialog} from './Access';
import {api, ApiError, readable} from './api';
import {money, team, today, type Client, type Project, type Quote} from './model';
import './projects.css';
import {Wallet} from 'lucide-react';

type Props = {
  clients: Client[];
  projects: Project[];
  quotes: Quote[];
  save: (project: Project) => Promise<void>;
  onClient: (id: string) => void;
  onFinance: (id: string) => void;
};
type Status = Project['status'];
type Tab = 'project' | 'tasks' | 'github';
type Editor = {initial: Project; tab: Tab};
const labels: Record<Status, string> = {
  planned: 'Planificado',
  active: 'En curso',
  paused: 'En pausa',
  done: 'Finalizado',
};
const statuses = Object.keys(labels) as Status[];
const tabs: Record<Tab, string> = {project: 'Proyecto', tasks: 'Tareas', github: 'GitHub'};
const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
const repoName = (s: string) => /^[A-Za-z0-9_.-]{1,100}$/.test(s) && s !== '.' && s !== '..';
const dateFormat = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Lima',
});
function dateText(value: string) {
  const date = new Date(value.length === 10 ? value + 'T12:00:00-05:00' : value);
  return isNaN(date.getTime()) ? 'Sin fecha' : dateFormat.format(date).replace('.', '');
}
function blank(client?: Client): Project {
  return {
    id: crypto.randomUUID(),
    clientId: client?.id || '',
    quoteId: '',
    title: '',
    advisor: client?.advisor ?? 0,
    status: 'planned',
    due: '',
    repo: '',
    tasks: [],
    createdAt: '',
    version: 0,
  };
}
function Progress({tasks}: {tasks: Project['tasks']}) {
  const count = tasks.filter((t) => t.done).length;
  const percent = tasks.length ? Math.round((count * 100) / tasks.length) : 0;
  return (
    <span className="pj-progress">
      <span>
        <ListChecks size={16} aria-hidden />
        {tasks.length ? count + ' de ' + tasks.length + ' completadas' : 'Sin tareas'}
        {!!tasks.length && <b>{percent}%</b>}
      </span>
      <progress aria-label="Progreso de tareas" max={100} value={percent} />
    </span>
  );
}

export default function Projects({clients, quotes, projects, save, onClient, onFinance}: Props) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [advisor, setAdvisor] = useState('');
  const people = new Map(clients.map((c) => [c.id, c.name]));
  const sources = new Map(quotes.map((q) => [q.id, q]));
  const now = today();
  const term = normalize(query);
  const results = projects.filter(
    (p) =>
      (!status || status === p.status) &&
      (!advisor || advisor === String(p.advisor)) &&
      (!term ||
        normalize(
          [p.title, people.get(p.clientId), p.repo, sources.get(p.quoteId)?.number].join(' '),
        ).includes(term)),
  );
  function clear() {
    setQuery('');
    setStatus('');
    setAdvisor('');
  }
  return (
    <section className="pj-view" aria-labelledby="pj-heading">
      <header className="page-title">
        <h1 id="pj-heading">Proyectos</h1>
        {clients.length ? (
          <button
            className="btn primary"
            onClick={() =>
              setEditor({
                initial: blank(clients.length === 1 ? clients[0] : undefined),
                tab: 'project',
              })
            }
          >
            <Plus aria-hidden />
            Nuevo proyecto
          </button>
        ) : (
          <button className="btn primary" onClick={() => onClient('')}>
            <UserPlus aria-hidden />
            Crear cliente
          </button>
        )}
      </header>
      {!!projects.length && (
        <div className="pj-tools">
          <label className="pj-search">
            <Search size={17} aria-hidden />
            <input
              type="search"
              aria-label="Buscar por proyecto, cliente, repositorio o cotización"
              value={query}
              placeholder="Buscar proyecto, cliente o repositorio"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Filtrar por estado"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Todos los estados</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {labels[s]}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por asesor"
            value={advisor}
            onChange={(e) => setAdvisor(e.target.value)}
          >
            <option value="">Todos los asesores</option>
            {team.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <span role="status">
            {results.length} {results.length === 1 ? 'proyecto' : 'proyectos'}
          </span>
        </div>
      )}
      {results.length ? (
        <div className="pj-grid">
          {results.map((p) => {
            const customer = people.get(p.clientId);
            const quote = sources.get(p.quoteId);
            const late = p.due && p.due < now && p.status !== 'done';
            const edit = (tab: Tab) => setEditor({initial: p, tab});
            return (
              <article className="surface pj-card" key={p.id}>
                <header>
                  <span className={'pj-state pj-' + p.status}>{labels[p.status]}</span>
                  <span className={late ? 'pj-late' : ''} title="Fecha de entrega">
                    <CalendarDays size={14} aria-hidden />
                    {late && 'Venció '}
                    {p.due ? dateText(p.due) : 'Sin fecha'}
                  </span>
                </header>
                <h2>
                  <button
                    onClick={() => edit('project')}
                    title={p.title}
                    aria-label={'Editar proyecto ' + p.title}
                  >
                    <span>{p.title}</span>
                    <Pencil size={15} aria-hidden />
                  </button>
                </h2>
                <div className="pj-client">
                  {customer && (
                    <button
                      className="text-link"
                      onClick={() => onClient(p.clientId)}
                      aria-label={'Ver cliente ' + customer}
                    >
                      <span>{customer}</span>
                      <ArrowUpRight size={14} aria-hidden />
                    </button>
                  )}
                  {quote && <span>{quote.number}</span>}
                </div>
                <button
                  className="pj-open-tasks"
                  onClick={() => edit('tasks')}
                  aria-label={'Gestionar tareas de ' + p.title}
                >
                  <Progress tasks={p.tasks} />
                </button>
                <footer>
                  <span className="pj-assignee">
                    <b aria-hidden>{team[p.advisor][0]}</b>
                    {team[p.advisor]}
                  </span>
                  <button
                    className="text-link"
                    onClick={() => onFinance(p.id)}
                    aria-label={'Finanzas de ' + p.title}
                  >
                    <Wallet size={15} aria-hidden />
                    Finanzas
                  </button>
                  <button
                    className="text-link"
                    onClick={() => edit('github')}
                    title={p.repo || 'Vincular repositorio'}
                    aria-label={'GitHub de ' + p.title}
                  >
                    <GitBranch size={15} aria-hidden />
                    <span>{p.repo || 'Vincular repo'}</span>
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface pj-empty">
          <FolderKanban size={36} strokeWidth={1.6} aria-hidden />
          {projects.length ? (
            <>
              <h2>Sin coincidencias</h2>
              <button className="text-link" onClick={clear}>
                Limpiar filtros
              </button>
            </>
          ) : (
            <>
              <h2>Aún no hay proyectos</h2>
              <p>
                {clients.length
                  ? 'Crea un proyecto aquí o marca una cotización como aceptada para generarlo automáticamente.'
                  : 'Registra un cliente para crear tu primer proyecto.'}
              </p>
            </>
          )}
        </div>
      )}
      {editor && (
        <ProjectDialog
          key={editor.initial.id}
          {...editor}
          clients={clients}
          source={sources.get(editor.initial.quoteId)}
          close={() => setEditor(null)}
          save={async (p) => {
            await save(p);
            if (!p.version) clear();
          }}
        />
      )}
    </section>
  );
}

function ProjectDialog({
  initial,
  tab,
  clients,
  source,
  close,
  save,
}: Editor & Pick<Props, 'clients' | 'save'> & {source?: Quote; close: () => void}) {
  const [item, setItem] = useState(initial);
  const [page, setPage] = useState(tab);
  const [gitOpen, setGitOpen] = useState(tab === 'github');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const focus = useRef('');
  function show(next: Tab) {
    setPage(next);
    if (next === 'github') setGitOpen(true);
  }
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [page]);
  useLayoutEffect(() => {
    if (focus.current) {
      body.current?.querySelector<HTMLInputElement>('#' + focus.current)?.focus();
      focus.current = '';
    }
  });
  const tasks = item.tasks;
  function updateTask(index: number, values: Partial<Project['tasks'][number]>) {
    setItem({...item, tasks: tasks.map((t, i) => (i === index ? {...t, ...values} : t))});
  }
  function addTask() {
    if (tasks.length >= 50) return;
    focus.current = 'pj-task-' + tasks.length;
    setItem({...item, tasks: [...tasks, {title: '', done: false}]});
  }
  function invalid(field: string, section: Tab, message: string) {
    show(section);
    setError(message);
    focus.current = field;
    // El campo puede estar ya montado y el mensaje ser idéntico al anterior.
    body.current?.querySelector<HTMLInputElement>('#' + field)?.focus();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const data = {
      ...item,
      title: item.title.trim(),
      repo: item.repo.trim(),
      tasks: tasks.map((t) => ({...t, title: t.title.trim()})),
    };
    if (!data.title) return invalid('pj-title', 'project', 'Indica el nombre del proyecto.');
    if (!data.clientId) return invalid('pj-client', 'project', 'Selecciona un cliente.');
    const due = event.currentTarget.querySelector<HTMLInputElement>('#pj-due');
    if (due && !due.validity.valid)
      return invalid('pj-due', 'project', 'Revisa la fecha de entrega.');
    const missing = data.tasks.findIndex((t) => !t.title);
    if (missing >= 0)
      return invalid('pj-task-' + missing, 'tasks', 'Escribe el nombre de la tarea o elimínala.');
    if (data.repo && !repoName(data.repo))
      return invalid(
        'pj-repo',
        'github',
        'Escribe solo el nombre del repositorio, sin la organización ni la URL.',
      );
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await save(data);
      close();
    } catch (e) {
      setError(readable(e));
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <Dialog
      heading={initial.version ? 'Editar proyecto' : 'Nuevo proyecto'}
      busy={busy}
      close={close}
    >
      <form
        className="pj-form"
        noValidate
        onSubmit={submit}
        onInput={() => {
          if (error) setError('');
        }}
      >
        <div className="pj-tabs" role="group" aria-label="Secciones del proyecto">
          {(Object.keys(tabs) as Tab[]).map((t) => (
            <button type="button" key={t} aria-pressed={page === t} onClick={() => show(t)}>
              {tabs[t]}
              {t === 'tasks' && <span>{tasks.length}</span>}
            </button>
          ))}
        </div>
        <div className="pj-body" ref={body}>
          {page !== 'project' && item.title.trim() && <h3 className="pj-caption">{item.title}</h3>}
          <fieldset disabled={busy} className="pj-fields" hidden={page !== 'project'}>
            <label className="pj-wide">
              Nombre del proyecto
              <input
                id="pj-title"
                value={item.title}
                maxLength={140}
                aria-required
                onChange={(e) => setItem({...item, title: e.target.value})}
              />
            </label>
            <label className="pj-wide">
              Cliente
              <select
                id="pj-client"
                value={item.clientId}
                disabled={Boolean(item.quoteId)}
                aria-required
                onChange={(e) => {
                  const client = clients.find((c) => c.id === e.target.value);
                  setItem({
                    ...item,
                    clientId: e.target.value,
                    advisor: client?.advisor ?? item.advisor,
                  });
                }}
              >
                <option value="">Selecciona un cliente</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.phone && ' · ' + c.phone}
                  </option>
                ))}
              </select>
              {source && (
                <small>
                  Creado desde {source.number} · {money(source.amount, source.currency)}
                </small>
              )}
            </label>
            <label>
              Estado
              <select
                value={item.status}
                onChange={(e) => setItem({...item, status: e.target.value as Status})}
              >
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {labels[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Asesor
              <select
                value={item.advisor}
                onChange={(e) => setItem({...item, advisor: e.target.value === '1' ? 1 : 0})}
              >
                {team.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="pj-wide">
              Fecha de entrega (opcional)
              <input
                id="pj-due"
                type="date"
                max="9999-12-31"
                value={item.due}
                onChange={(e) => setItem({...item, due: e.target.value})}
              />
            </label>
          </fieldset>
          <fieldset className="pj-tasks" disabled={busy} hidden={page !== 'tasks'}>
            <Progress tasks={tasks} />
            {tasks.map((task, i) => (
              <div className="pj-task" key={i}>
                <input
                  type="checkbox"
                  aria-label={'Completar ' + (task.title || 'tarea ' + (i + 1))}
                  checked={task.done}
                  onChange={(e) => updateTask(i, {done: e.target.checked})}
                />
                <input
                  id={'pj-task-' + i}
                  aria-label={'Tarea ' + (i + 1)}
                  value={task.title}
                  maxLength={200}
                  placeholder="Nombre de la tarea"
                  onChange={(e) => updateTask(i, {title: e.target.value})}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (task.title.trim()) addTask();
                    }
                  }}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={'Eliminar tarea ' + (i + 1)}
                  onClick={() => {
                    focus.current =
                      tasks.length === 1 ? 'pj-add' : 'pj-task-' + Math.min(i, tasks.length - 2);
                    setItem({...item, tasks: tasks.filter((_, n) => n !== i)});
                  }}
                >
                  <Trash2 size={17} aria-hidden />
                </button>
              </div>
            ))}
            {tasks.length < 50 ? (
              <button id="pj-add" type="button" className="text-link" onClick={addTask}>
                <Plus size={16} aria-hidden />
                Añadir tarea
              </button>
            ) : (
              <p>Límite de 50 tareas por proyecto.</p>
            )}
          </fieldset>
          {gitOpen && (
            <fieldset hidden={page !== 'github'} disabled={busy}>
              <GitHubPanel name={item.repo} change={(repo) => setItem({...item, repo})} />
            </fieldset>
          )}
        </div>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <footer className="sheet-end">
          <button type="button" disabled={busy} className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="btn primary">
            <Save aria-hidden />
            {busy ? 'Guardando…' : initial.version ? 'Guardar cambios' : 'Crear proyecto'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

type Repo = {name: string; branch: string; pushedAt: string};
type Activity = {
  commits: {sha: string; message: string; date: string}[];
  pulls: {number: number; title: string}[];
  runs: {id: number; name: string; status: string; conclusion: string | null}[];
};
const github = 'https://github.com/SynPla-Org/';
function gitError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404)
      return 'Este repositorio es privado o no existe. Verifica el nombre en GitHub.';
    if (error.status === 429 || error.body.error === 'rate_limit')
      return 'GitHub alcanzó su límite de consultas. Vuelve a intentarlo más tarde.';
    if (error.status === 503)
      return 'GitHub no está disponible ahora. Puedes guardar el proyecto igualmente.';
  }
  return readable(error);
}
function useGitHub<T>(path: 'github' | `github?repo=${string}`) {
  const [result, setResult] = useState<{data?: T; error?: string}>({});
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => {
        if (current) setResult({data});
      },
      (e) => {
        if (current) setResult({error: gitError(e)});
      },
    );
    return () => {
      current = false;
    };
  }, [path, version]);
  function reload() {
    setResult({});
    setVersion((v) => v + 1);
  }
  return {...result, reload};
}
function GitIssue({error, retry}: {error: string; retry: () => void}) {
  return (
    <div className="pj-issue">
      <p role="alert">{error}</p>
      <button className="text-link" type="button" onClick={retry}>
        Reintentar
      </button>
    </div>
  );
}
function GitHubPanel({name, change}: {name: string; change: (repo: string) => void}) {
  const {data, error, reload} = useGitHub<{repos: Repo[]}>('github');
  const repos = data?.repos.filter((r) => repoName(r.name)) || [];
  const [manual, setManual] = useState(false);
  const [requested, setRequested] = useState('');
  const found = repos.find((r) => r.name.toLowerCase() === name.toLowerCase());
  const input = manual || Boolean(name && !found && (data || error));
  const repo = name.trim();
  const valid = repoName(repo);
  const visible = valid && (Boolean(found && !input) || requested === repo);
  return (
    <div className="pj-git">
      <label>
        Repositorio de SynPla-Org
        <select
          value={input ? '$' : found?.name || name}
          onChange={(e) => {
            const value = e.target.value;
            setManual(value === '$');
            setRequested('');
            change(value === '$' ? '' : value);
          }}
        >
          <option value="">Sin repositorio</option>
          {name && !found && !input && <option value={name}>{name}</option>}
          {repos.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
          <option value="$">Escribir nombre o vincular uno privado</option>
        </select>
      </label>
      {input && (
        <label>
          Nombre del repositorio
          <input
            id="pj-repo"
            value={name}
            spellCheck={false}
            autoCapitalize="none"
            maxLength={100}
            onChange={(e) => {
              setRequested('');
              change(e.target.value);
            }}
          />
          <small>
            Escribe solo el nombre. La actividad de los repositorios privados se consulta en GitHub.
          </small>
        </label>
      )}
      {error ? (
        <GitIssue error={error} retry={reload} />
      ) : !data ? (
        <p role="status">Cargando repositorios públicos…</p>
      ) : (
        !repos.length && <p>No hay repositorios públicos disponibles.</p>
      )}
      {valid && (
        <div className="pj-repo">
          <a
            className="text-link"
            href={github + encodeURIComponent(repo)}
            target="_blank"
            rel="noreferrer"
          >
            <GitBranch size={16} aria-hidden />
            SynPla-Org/{repo}
            <ArrowUpRight size={15} aria-hidden />
          </a>
          {found && (
            <p>
              Rama principal · {found.branch}
              {found.pushedAt && ' · Último cambio ' + dateText(found.pushedAt)}
            </p>
          )}
          {input && !visible && (
            <button className="text-link" type="button" onClick={() => setRequested(repo)}>
              Consultar actividad pública
            </button>
          )}
        </div>
      )}
      {visible && <GitHubActivity key={repo} name={repo} />}
    </div>
  );
}

const runLabels: Record<string, string> = {
  queued: 'En cola',
  in_progress: 'En curso',
  completed: 'Finalizada',
  cancelled: 'Cancelada',
  success: 'Correcta',
  failure: 'Fallida',
  skipped: 'Omitida',
  waiting: 'En espera',
  pending: 'Pendiente',
  timed_out: 'Tiempo agotado',
  action_required: 'Requiere atención',
};
function GitHubActivity({name}: {name: string}) {
  const path = `github?repo=${encodeURIComponent(name)}` as const;
  const {data, error, reload} = useGitHub<Activity>(path);
  if (error) return <GitIssue error={error} retry={reload} />;
  if (!data) return <p role="status">Cargando actividad pública…</p>;
  const base = github + encodeURIComponent(name);
  const commits = data.commits.filter((c) => /^[0-9a-f]{7,64}$/i.test(c.sha));
  const pulls = data.pulls.filter((pr) => Number.isSafeInteger(pr.number) && pr.number > 0);
  const runs = data.runs.filter((run) => Number.isSafeInteger(run.id) && run.id > 0);
  return (
    <div className="pj-activity">
      <header>
        <h3>Actividad pública</h3>
        <button className="icon" type="button" onClick={reload} aria-label="Actualizar actividad">
          <RotateCw size={16} aria-hidden />
        </button>
      </header>
      <h4>
        <GitCommitHorizontal size={17} aria-hidden />
        Últimos commits
      </h4>
      {commits.length ? (
        commits.map((c) => (
          <a key={c.sha} href={base + '/commit/' + c.sha} target="_blank" rel="noreferrer">
            <span>{c.message.split('\n')[0] || c.sha.slice(0, 7)}</span>
            <small>{dateText(c.date)}</small>
          </a>
        ))
      ) : (
        <p>Sin commits recientes.</p>
      )}
      <h4>
        <GitPullRequest size={16} aria-hidden />
        Pull requests abiertos
      </h4>
      {pulls.length ? (
        pulls.map((pr) => (
          <a key={pr.number} href={base + '/pull/' + pr.number} target="_blank" rel="noreferrer">
            <span>{pr.title}</span>
            <small>#{pr.number}</small>
          </a>
        ))
      ) : (
        <p>Sin pull requests abiertos.</p>
      )}
      <h4>
        <Workflow size={16} aria-hidden />
        GitHub Actions
      </h4>
      {runs.length ? (
        runs.map((run) => (
          <a key={run.id} href={base + '/actions/runs/' + run.id} target="_blank" rel="noreferrer">
            <span>{run.name}</span>
            <small data-result={run.conclusion}>
              {runLabels[run.conclusion || run.status] || 'Sin resultado'}
            </small>
          </a>
        ))
      ) : (
        <p>Sin ejecuciones recientes.</p>
      )}
    </div>
  );
}
