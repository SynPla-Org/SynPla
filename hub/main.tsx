import {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  Aperture,
  ChartSpline,
  LayoutDashboard,
  PanelsTopLeft,
  Files,
  FolderKanban,
  Wallet,
  UsersRound,
  LogOut,
  RotateCw,
  Check,
  ChevronDown,
} from 'lucide-react';
import {
  type Auth,
  type Client,
  type Data,
  type Project,
  type Quote,
  type Stage,
  type StaffUser,
  type User,
  today,
  afterDays,
} from './model';
import {api, ApiError, readable} from './api';
import {Brand, Login, TeamDialog} from './Access';
import {ClientDialog} from './ClientDialog';
import {Summary} from './Summary';
import './style.css';
import Board from './Board';
import Quotes from './Quotes';
import Projects from './Projects';
import Finance from './Finance';
import Analytics from './Analytics';
import Photography from './Photography';
import './staff.css';

const pages = [
  'Resumen',
  'Clientes',
  'Cotizaciones',
  'Proyectos',
  'Finanzas',
  'Analítica',
  'Fotografía',
];
const icons = [LayoutDashboard, PanelsTopLeft, Files, FolderKanban, Wallet, ChartSpline, Aperture];
const fragments = [
  '#resumen',
  '#clientes',
  '#cotizaciones',
  '#proyectos',
  '#finanzas',
  '#analitica',
  '#fotografia',
];
const current = () => Math.max(0, fragments.indexOf(location.hash));

function App() {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Auth>('auth')
      .then(setAuth)
      .catch((e) => setError(readable(e)));
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const currentUser = auth?.user;
  useEffect(() => {
    if (!currentUser) return;
    try {
      localStorage.setItem('synpla:team:v1', '1');
    } catch {
      /* También se aplica en el servidor. */
    }
    try {
      sessionStorage.removeItem('synpla:tab:v1');
    } catch {
      /* Almacenamiento opcional. */
    }
  }, [currentUser]);
  if (!auth?.user) return <Login auth={auth} initialError={error} onSession={setAuth} />;
  if ('role' in auth.user) return <PhotoWorkspace key={auth.user.id} member={auth.user} />;
  return <Workspace auth={auth} user={auth.user} update={setAuth} />;
}

function PhotoWorkspace({member}: {member: StaffUser}) {
  const [refresh, bump] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = 'Mis encargos · Fotografía · SYNPLA Hub';
    const resume = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const auth = await api<Auth>('auth');
        if (!auth.user || !('role' in auth.user) || auth.user.id !== member.id) {
          location.reload();
          return;
        }
        bump((n) => n + 1);
        setError('');
      } catch (e) {
        setError(readable(e));
      }
    };
    document.addEventListener('visibilitychange', resume);
    const timer = window.setInterval(resume, 120000);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.clearInterval(timer);
    };
  }, [member.id]);
  const signOut = async () => {
    setBusy(true);
    try {
      await api('auth', 'DELETE');
      window.google?.accounts.id.disableAutoSelect();
      location.replace('/hub/');
    } catch (e) {
      setBusy(false);
      setError(readable(e));
    }
  };
  return (
    <>
      <header className="top">
        <div className="topbox staff-top">
          <Brand />
          <div className="tools">
            <strong className="staff-identity">{member.name}</strong>
            <button
              className="icon"
              aria-label="Actualizar encargos"
              onClick={() => bump((n) => n + 1)}
            >
              <RotateCw size={18} />
            </button>
            <button
              className="btn staff-out"
              aria-label="Cerrar sesión"
              disabled={busy}
              onClick={signOut}
            >
              <LogOut size={17} /> <span>Salir</span>
            </button>
          </div>
        </div>
      </header>
      <main className="hub-main">
        {error && (
          <div role="alert" className="err">
            {error}
          </div>
        )}
        <Photography member={member} refresh={refresh} />
      </main>
    </>
  );
}

function Workspace({auth, user, update}: {auth: Auth; user: User; update: (a: Auth) => void}) {
  const [page, setPage] = useState(current);
  const [data, setData] = useState<Data | null>(null);
  const [photoRefresh, setPhotoRefresh] = useState(0);
  const pending = (auth.requests?.length ?? 0) + (auth.staffRequests?.length ?? 0);
  const [analyticsRefresh, setAnalyticsRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [client, setClient] = useState<Client | null>(null);
  const [scope, setScope] = useState('*');
  const [team, setTeam] = useState(false);
  const [menu, setMenu] = useState(false);
  const [quote, setQuote] = useState<{clientId: string} | null>(null);
  const seq = useRef(0);
  const writing = useRef(false);
  const profile = useRef<HTMLDivElement>(null);
  const timeout = useRef<number | undefined>(undefined);
  function notify(text: string) {
    clearTimeout(timeout.current);
    setMessage(text);
    timeout.current = window.setTimeout(() => setMessage(''), 3200);
  }
  function expired(e: unknown) {
    if (e instanceof ApiError && e.status === 401) location.reload();
  }
  async function checkAccess() {
    const next = await api<Auth>('auth');
    if (
      !next.user ||
      'role' in next.user ||
      next.user.email !== user.email ||
      next.user.advisor !== user.advisor
    ) {
      location.reload();
      return;
    }
    update(next);
    setPhotoRefresh((n) => n + 1);
  }
  async function reload(alsoAuth = true) {
    if (writing.current) return;
    const n = ++seq.current;
    setBusy(true);
    try {
      if (alsoAuth) await checkAccess();
      const result = await api<Data>('data');
      if (n === seq.current) {
        setData(result);
        setError('');
      }
    } catch (e) {
      expired(e);
      if (n === seq.current) setError(readable(e));
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    void reload(false);
    const hash = () => {
      setPage(current());
      setMenu(false);
      if (location.hash !== '#seguimientos') window.scrollTo(0, 0);
    };
    const resume = () => {
      if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]'))
        void reload();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
    };
    const outside = (e: Event) => {
      if (!profile.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener('hashchange', hash);
    document.addEventListener('visibilitychange', resume);
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    const poll = window.setInterval(resume, 120000);
    return () => {
      clearInterval(poll);
      clearTimeout(timeout.current);
      window.removeEventListener('hashchange', hash);
      document.removeEventListener('visibilitychange', resume);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, []);
  useEffect(() => {
    document.title = pages[page] + ' · SYNPLA Hub';
  }, [page]);
  async function save(
    kind: 'quote' | 'client' | 'project',
    item: Quote | Client | Project,
    confirm: string,
  ) {
    if (writing.current) throw Error('Espera a que termine el guardado.');
    ++seq.current;
    writing.current = true;
    setBusy(true);
    try {
      const result = await api<Data>('data', 'POST', {kind, item});
      const created =
        kind === 'quote' &&
        result.projects.some((p) => p.quoteId === item.id) &&
        !data?.projects.some((p) => p.quoteId === item.id);
      setData(result);
      setError('');
      notify(created ? 'Cotización aceptada · Proyecto creado' : confirm);
    } catch (e) {
      expired(e);
      if (e instanceof ApiError && e.status === 409)
        setError('Hay cambios recientes. Actualiza antes de editar otra vez.');
      throw e;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    setMenu(false);
    try {
      await api('auth', 'DELETE');
      window.google?.accounts.id.disableAutoSelect();
      location.replace('/hub/');
    } catch (e) {
      setError(readable(e));
    }
  }
  function change(index: number) {
    location.hash = fragments[index];
    setPage(index);
  }
  function open(id: string, stage: Stage = 'new') {
    if (!id)
      setClient({
        id: crypto.randomUUID(),
        version: 0,
        createdAt: '',
        name: '',
        phone: '',
        detail: '',
        budget: '',
        service: '',
        advisor: user.advisor,
        stage,
        nextAction: 'Contactar por WhatsApp',
        followUp: afterDays(today(), 3),
      });
    else setClient(data?.clients.find((c) => c.id === id) ?? null);
  }
  function newQuote(clientId = '') {
    setQuote({clientId});
    change(2);
  }
  const access = () => {
    setMenu(false);
    setTeam(true);
    void checkAccess().catch((e) => setError(readable(e)));
  };
  return (
    <>
      <header className="top">
        <div className="topbox">
          <a href="#resumen" aria-label="SYNPLA Hub · Resumen">
            <Brand />
          </a>
          <nav>
            {pages.map((name, i) => {
              const Icon = icons[i];
              return (
                <a key={i} href={fragments[i]} aria-current={page === i ? 'page' : undefined}>
                  <Icon size={17} />
                  {name}
                </a>
              );
            })}
          </nav>
          <div className="tools">
            <button
              className="icon"
              title="Actualizar datos"
              aria-label="Actualizar datos"
              disabled={busy}
              onClick={() => {
                if (page === 5) setAnalyticsRefresh((n) => n + 1);
                void reload();
              }}
            >
              <RotateCw size={18} className={busy ? 'spinning' : ''} />
            </button>
            {user.advisor === 1 && (
              <button
                className="icon adm"
                onClick={access}
                title="Accesos del equipo"
                aria-label={'Accesos del equipo · ' + pending + ' pendientes'}
              >
                <UsersRound size={19} />
                {!!pending && <i />}
              </button>
            )}
            <div ref={profile} className="profile">
              <button
                className="person"
                onClick={() => setMenu(!menu)}
                aria-label={'Cuenta de ' + user.name}
                aria-expanded={menu}
              >
                <b>{user.name.charAt(0)}</b>
                <span>{user.name}</span>
                <ChevronDown size={15} />
              </button>
              {menu && (
                <div className="account">
                  <strong>{user.name}</strong>
                  <small>{user.email}</small>
                  {user.advisor === 1 && (
                    <button onClick={access}>
                      <UsersRound size={16} />
                      Accesos del equipo
                    </button>
                  )}
                  <button onClick={logout}>
                    <LogOut size={16} />
                    Cerrar sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main className="hub-main">
        {error && (
          <div className="err" role="alert">
            {error}{' '}
            <button className="text-link" onClick={() => void reload()}>
              Actualizar
            </button>
          </div>
        )}
        {user.advisor === 1 && !!pending && (
          <button className="pending" onClick={access}>
            <UsersRound size={17} /> Hay solicitudes de acceso pendientes. <strong>Revisar</strong>
          </button>
        )}
        {!data && !error && page !== 6 && <p role="status">Cargando tu espacio…</p>}
        {data && page === 0 && (
          <Summary
            {...data}
            photoRefresh={photoRefresh}
            open={open}
            change={change}
            addQuote={() => newQuote()}
          />
        )}
        {data && page === 1 && (
          <Board
            clients={data.clients}
            open={open}
            move={(c, s) => save('client', {...c, stage: s}, 'Etapa actualizada')}
          />
        )}
        {data && page === 2 && (
          <Quotes
            {...data}
            save={(q) => save('quote', q, 'Cotización guardada')}
            start={quote}
            onStartHandled={() => setQuote(null)}
            onClient={open}
          />
        )}
        {data && page === 3 && (
          <Projects
            {...data}
            save={(p) => save('project', p, 'Proyecto guardado')}
            onClient={open}
            onFinance={(id) => {
              setScope(id);
              change(4);
            }}
          />
        )}
        {data && page === 4 && (
          <Finance
            {...data}
            scope={scope}
            setScope={setScope}
            notify={notify}
            goProjects={() => change(3)}
          />
        )}
        {data && page === 5 && <Analytics refresh={analyticsRefresh} />}
        {page === 6 && (
          <Photography
            refresh={photoRefresh}
            openAccess={user.advisor === 1 ? access : undefined}
          />
        )}
      </main>
      {team && user.advisor === 1 && (
        <TeamDialog
          auth={auth}
          close={() => setTeam(false)}
          refresh={checkAccess}
          notify={notify}
        />
      )}
      {client && (
        <ClientDialog
          initial={client}
          save={(c) => save('client', c, 'Cliente guardado')}
          close={() => setClient(null)}
          quote={newQuote}
        />
      )}
      {message && (
        <div className="toast" role="status">
          <Check size={18} />
          {message}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
