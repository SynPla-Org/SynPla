import {useEffect, useRef, useState, type ReactNode} from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock3,
  Copy,
  LoaderCircle,
  Mail,
  ShieldCheck,
  X,
  UserRoundCheck,
} from 'lucide-react';
import {api, ApiError, readable} from './api';
import type {Auth} from './model';

type GoogleSignIn = {
  initialize: (options: {
    client_id: string;
    nonce: string;
    callback: (data: {credential: string}) => void;
    auto_select: boolean;
  }) => void;
  renderButton: (el: HTMLElement, options: Record<string, string | number | boolean>) => void;
  disableAutoSelect: () => void;
};
declare global {
  interface Window {
    google?: {accounts: {id: GoogleSignIn}};
  }
}

// El SDK de Google solo se carga cuando hay que iniciar sesión.
let gis: Promise<GoogleSignIn> | undefined;
function google() {
  if (!gis)
    gis = new Promise<GoogleSignIn>((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'https://accounts.google.com/gsi/client';
      tag.async = true;
      const fail = () =>
        reject(
          new Error(
            'No se pudo cargar el botón de Google. Comprueba tu conexión y vuelve a intentarlo.',
          ),
        );
      const timeout = setTimeout(fail, 15000);
      tag.onload = () => {
        clearTimeout(timeout);
        window.google?.accounts?.id ? resolve(window.google.accounts.id) : fail();
      };
      tag.onerror = fail;
      document.head.append(tag);
    });
  return gis;
}

export function Dialog({
  heading,
  close,
  children,
  busy = false,
  small = false,
}: {
  heading: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
  small?: boolean;
}) {
  const el = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = el.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={'sheet' + (small ? ' small' : '')}
      aria-labelledby="sheet-title"
      ref={el}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="sheet-head">
        <h2 id="sheet-title">{heading}</h2>
        <button className="icon" type="button" aria-label="Cerrar" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <img src="/assets/logo-navy.svg" alt="SYNPLA" />
      <b>Hub</b>
    </span>
  );
}

function Blueprint() {
  return (
    <svg viewBox="0 0 620 560" className="blueprint" aria-hidden="true">
      <defs>
        <linearGradient id="glass" x1="0" y1="0" x2="0.86" y2="1">
          <stop stopColor="#638aff" stopOpacity=".72" />
          <stop offset="1" stopColor="#2737dd" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#95aaff" />
          <stop offset=".49" stopColor="#374bee" />
          <stop offset=".52" stopColor="#263594" />
          <stop offset="1" stopColor="#5783ff" />
        </linearGradient>
        <linearGradient id="white" x2=".9" y2="1">
          <stop stopColor="white" />
          <stop offset="1" stopColor="#baccff" />
        </linearGradient>
        <pattern id="iso" width="64" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 0 64 32M0 32 64 0" stroke="#869bff" strokeWidth=".7" strokeOpacity=".34" />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".32" stopColor="white" />
          <stop offset="1" />
        </radialGradient>
        <mask id="grain">
          <rect width="620" height="560" fill="url(#fade)" />
        </mask>
        <path
          id="slab"
          d="M98 260 293 161Q310 153 327 161L522 260Q541 270 522 280L327 379Q310 387 293 379L98 280Q79 270 98 260Z"
        />
        <path
          id="mark"
          d="M48 124L292 0L482 98L262 208L476 321V446L248 570L142 512V478L411 337L48 139ZM0 144L360 340L269 389L116 307V494L0 429Z"
        />
      </defs>
      <rect width="620" height="560" fill="url(#iso)" mask="url(#grain)" />
      <g fill="none" stroke="#738aff" strokeWidth="1.3" strokeDasharray="3 6">
        <path d="M89 250V378M531 250V378M310 40V522M112 143 536 359M508 143 84 359" />
        <use href="#slab" y="110" />
      </g>
      {[78, 39, 0].map((y, i) => (
        <g key={y} transform={'translate(0 ' + y + ')'} opacity={[0.45, 0.8, 1][i]}>
          <use href="#slab" fill="none" stroke="url(#edge)" strokeWidth="3" y="8" />
          <use href="#slab" fill="url(#glass)" stroke="#96adff" strokeWidth="1.6" />
          <path d="m128 284 163 83m39 0 161-82" fill="none" stroke="#96e8ff" opacity=".7" />
        </g>
      ))}
      <g transform="translate(208 78) scale(.423)">
        {Array.from({length: 23}, (_, i) => (
          <use key={i} href="#mark" x={22 - i} y={25 - i} fill="url(#edge)" />
        ))}
        <use href="#mark" fill="url(#white)" stroke="white" strokeWidth="2" />
      </g>
      {[
        [90, 272],
        [531, 272],
        [310, 461],
        [136, 155],
        [490, 154],
      ].map(([x, y]) => (
        <g key={x} transform={'translate(' + x + ' ' + y + ')'}>
          <circle r="11" fill="#5aeac7" opacity=".16" />
          <circle r="3.7" fill="#78ffd8" />
        </g>
      ))}
    </svg>
  );
}
export function Login({
  auth,
  onSession,
  initialError,
}: {
  auth: Auth | null;
  onSession: (a: Auth) => void;
  initialError: string;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<{email: string; credential: string} | null>(null);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const locking = useRef(false);
  async function verify(credential: string, requestAccess = false) {
    if (locking.current) return;
    locking.current = true;
    setBusy(true);
    try {
      const result = await api<Auth & {pending?: boolean}>('auth', 'POST', {
        credential,
        requestAccess,
      });
      if (result.pending) {
        setAsk(null);
        setPending(true);
      } else if (result.user) onSession(result);
      else setError('Vuelve a iniciar sesión.');
    } catch (e) {
      if (e instanceof ApiError && e.body.error === 'not_invited' && e.body.email)
        setAsk({credential, email: e.body.email});
      else if (e instanceof ApiError && e.body.error === 'pending') {
        setPending(true);
        setAsk(null);
      } else setError(readable(e));
    } finally {
      setBusy(false);
      locking.current = false;
    }
  }
  useEffect(() => {
    document.title = 'SYNPLA Hub · Acceso privado';
    if (!auth?.clientId || !auth.nonce) return;
    const {clientId, nonce} = auth;
    let active = true;
    google()
      .then((id) => {
        if (!active || !slot.current) return;
        id.initialize({
          client_id: clientId,
          nonce,
          auto_select: false,
          callback: (r) => {
            if (active) void verify(r.credential);
          },
        });
        id.renderButton(slot.current, {
          type: 'standard',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          theme: 'outline',
          locale: 'es',
          width: Math.min(354, slot.current.clientWidth),
        });
        setLoading(false);
      })
      .catch((e) => {
        if (active) setError(readable(e));
      });
    return () => {
      active = false;
    };
  }, [auth]);
  const msg = error || initialError;
  const reload = () => location.reload();
  return (
    <main className="signin">
      <section className="cover">
        <div className="cover-top">
          <img src="/assets/logo.svg" alt="SYNPLA" />
          <span>
            <i /> Hub
          </span>
        </div>
        <Blueprint />
        <div className="cover-text">
          Gestión comercial <span aria-hidden="true">/</span> SYNPLA
        </div>
      </section>
      <section className="access">
        <a className="home" href="/">
          <ArrowLeft size={16} /> Volver al portafolio
        </a>
        <div className="access-box">
          <div className="mobile-brand">
            <Brand />
          </div>
          <div className="access-logo">{pending ? <Clock3 /> : <ShieldCheck />}</div>
          <h1>{pending ? 'Solicitud enviada' : ask ? 'Solicitar acceso' : 'Entra a SYNPLA Hub'}</h1>
          {msg ? (
            <>
              <p role="alert">{msg}</p>
              <button className="btn" onClick={reload}>
                Volver a intentar
              </button>
            </>
          ) : pending ? (
            <>
              <p>
                Tu solicitud está pendiente de aprobación. Cuando te confirmen el acceso, vuelve a
                entrar con la misma cuenta.
              </p>
              <button className="btn" onClick={reload}>
                Volver al inicio
              </button>
            </>
          ) : ask ? (
            <>
              <p>
                El administrador verá tu correo de Google para confirmar tu identidad. La solicitud
                vence en 72 horas.
              </p>
              <strong className="req-email">{ask.email}</strong>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => verify(ask.credential, true)}
              >
                Solicitar acceso
              </button>
              <button className="text-link" onClick={reload} disabled={busy}>
                Cambiar de cuenta
              </button>
            </>
          ) : (
            <>
              <p>
                Usa tu cuenta de Google para gestionar clientes, cotizaciones, proyectos y finanzas.
              </p>
              <div className="gis" aria-busy={busy || loading}>
                {(busy || loading) && (
                  <div role="status">
                    {busy ? 'Verificando tu cuenta…' : 'Preparando el acceso…'}
                  </div>
                )}
                <div ref={slot} className={busy ? 'wait-google' : ''} />
              </div>
              <div className="hint">
                ¿Es tu primera vez? Elige tu cuenta y solicita acceso al administrador.
              </div>
            </>
          )}
        </div>
        <div className="access-footer">
          <span>Espacio privado del equipo</span>
          <a href="/" aria-label="Ir a SYNPLA">
            SYNPLA <ArrowUpRight size={14} />
          </a>
        </div>
      </section>
    </main>
  );
}

export function TeamDialog({
  auth,
  close,
  refresh,
  notify,
}: {
  auth: Auth;
  close: () => void;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [confirm, setConfirm] = useState<{action: string; id: string; email: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [mail, setMail] = useState<'idle' | 'sending' | 'sent' | {error: string}>('idle');
  const sending = mail === 'sending';
  const testing = useRef(false);
  const url = location.origin + '/hub/';
  useEffect(() => {
    if (mail !== 'sent') return;
    const timer = window.setTimeout(() => setMail('idle'), 10 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [mail]);
  async function testMail() {
    if (testing.current || busy || mail === 'sent') return;
    const unconfirmed =
      'No se pudo confirmar el envío. Revisa tu correo antes de repetir la prueba.';
    testing.current = true;
    setMail('sending');
    try {
      const result = await api<{ok: boolean}>('mail', 'POST', {});
      if (result.ok !== true) throw Error(unconfirmed);
      setMail('sent');
    } catch (e) {
      let message = readable(e);
      if (e instanceof ApiError) {
        if (e.status === 429)
          message = 'Espera 10 minutos desde la última prueba para enviar otra.';
        if (e.status === 502 || e.status === 0) message = unconfirmed;
        if (e.status === 503)
          message = 'Los avisos por Gmail no están disponibles ahora. Inténtalo más tarde.';
      }
      setMail({error: message});
    } finally {
      testing.current = false;
    }
  }
  async function apply() {
    if (!confirm || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('auth', 'PATCH', {action: confirm.action, id: confirm.id});
      await refresh();
      notify(
        confirm.action === 'approve'
          ? 'Acceso aprobado'
          : confirm.action === 'decline'
            ? 'Solicitud rechazada'
            : 'Acceso revocado',
      );
      setConfirm(null);
    } catch (e) {
      setError(readable(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog heading="Accesos del equipo" close={close} busy={busy || sending} small>
      <div className="team-dialog">
        {confirm ? (
          <>
            <p>
              {confirm.action === 'approve'
                ? 'Confirma con Ian que este es su correo. Podrá consultar y editar clientes, cotizaciones, proyectos y finanzas, y recibirá los avisos del equipo.'
                : confirm.action === 'revoke'
                  ? 'Esta cuenta perderá el acceso, dejará de recibir avisos y se cerrarán todas sus sesiones.'
                  : 'Se descartará la solicitud de esta cuenta.'}
            </p>
            <b>{confirm.email}</b>
            <div className="actions">
              <button className="btn" disabled={busy} onClick={() => setConfirm(null)}>
                Cancelar
              </button>
              <button className="btn primary" disabled={busy} onClick={apply}>
                {confirm.action === 'approve'
                  ? 'Confirmar acceso'
                  : confirm.action === 'revoke'
                    ? 'Revocar acceso'
                    : 'Rechazar solicitud'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="who">
              <ShieldCheck />
              <div>
                <strong>{auth.user?.name} · Administrador</strong>
                <small>{auth.user?.email}</small>
              </div>
            </div>
            {auth.partner ? (
              <div className="who">
                <UserRoundCheck />
                <div>
                  <strong>Ian · Asesor</strong>
                  <small>{auth.partner}</small>
                </div>
                <button
                  className="text-link"
                  disabled={sending}
                  onClick={() =>
                    setConfirm({action: 'revoke', id: auth.partner!, email: auth.partner!})
                  }
                >
                  Revocar
                </button>
              </div>
            ) : (
              <>
                <p>
                  Comparte el enlace con Ian. Después de entrar con Google, deberá seleccionar
                  «Solicitar acceso».
                </p>
                <div className="copy">
                  <code>{url}</code>
                  <button
                    className="btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(url);
                        setCopied(true);
                      } catch {
                        setError('Selecciona el enlace y cópialo manualmente.');
                      }
                    }}
                  >
                    {copied ? <Check /> : <Copy />}
                    {copied ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
                <h3>Solicitudes pendientes</h3>
                {auth.requests?.length ? (
                  auth.requests.map((r) => (
                    <div className="request" key={r.id}>
                      <b>{r.email}</b>
                      <div className="actions">
                        <button
                          className="btn"
                          disabled={sending}
                          onClick={() => setConfirm({...r, action: 'decline'})}
                        >
                          Rechazar
                        </button>
                        <button
                          className="btn primary"
                          disabled={sending}
                          onClick={() => setConfirm({...r, action: 'approve'})}
                        >
                          Aprobar
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p>No hay solicitudes pendientes.</p>
                )}
                <button
                  className="text-link"
                  disabled={busy || sending}
                  onClick={() => {
                    setBusy(true);
                    refresh()
                      .then(() => setError(''))
                      .catch((e) => setError(readable(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  {busy ? 'Actualizando…' : 'Actualizar solicitudes'}
                </button>
              </>
            )}
            <section className="mail-test" aria-labelledby="mail-heading">
              <h3 id="mail-heading">Avisos por Gmail</h3>
              <p id="mail-info">
                Las cuentas aprobadas recibirán las nuevas solicitudes de cotización. La prueba va
                solo a tu correo.
              </p>
              <div className="mail-row">
                <button
                  type="button"
                  className={mail === 'sent' ? 'btn mail-sent' : 'btn'}
                  aria-describedby="mail-info"
                  aria-busy={sending}
                  disabled={busy || sending || mail === 'sent'}
                  onClick={testMail}
                >
                  {sending ? (
                    <LoaderCircle className="spinning" aria-hidden />
                  ) : mail === 'sent' ? (
                    <Check aria-hidden />
                  ) : (
                    <Mail aria-hidden />
                  )}
                  Enviar prueba
                </button>
                {typeof mail === 'object' ? (
                  <span role="alert">{mail.error}</span>
                ) : (
                  <span role="status" aria-atomic="true">
                    {sending
                      ? 'Enviando la prueba a tu correo…'
                      : mail === 'sent'
                        ? 'Prueba enviada. Revisa tu correo.'
                        : 'Una prueba cada 10 minutos.'}
                  </span>
                )}
              </div>
            </section>
          </>
        )}
        {error && (
          <div className="err" role="alert">
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}
