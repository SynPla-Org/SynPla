// Abre SYNPLA Hub en local con una sesión de prueba, sin Google ni datos reales.
//   npm run dev:hub              entra como Ian (socio)
//   npm run dev:hub -- --admin   entra como Darío (administrador, ve «Accesos del equipo»)
//   npm run dev:hub -- --no-browser   no abre Chrome; muestra la cookie para pegarla a mano
// Usa la misma base D1 local que npm run dev (carpeta .wrangler/, ignorada por Git).
// Para empezar desde cero, detén el servidor y borra la carpeta .wrangler/.
// Nada de esto se publica: build.cjs no copia scripts/ y las credenciales son ficticias.
import {execFileSync, spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {schema} from '../functions/_schema.js';

const port = 8788;
const origin = `http://localhost:${port}`;
const admin = process.argv.includes('--admin');
const openBrowser = !process.argv.includes('--no-browser');
const accounts = [
  {advisor: 0, email: 'ian@example.org', subject: 'local-ian'},
  {advisor: 1, email: 'dario@example.org', subject: 'local-dario'},
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Otro servidor en el mismo puerto recibiría las peticiones sin las credenciales de prueba.
try {
  await fetch(origin, {signal: AbortSignal.timeout(1500)});
  console.error(
    `Ya hay un servidor en el puerto ${port}. Detén npm run dev u otra sesión y vuelve a intentarlo.`,
  );
  process.exit(1);
} catch {}

execFileSync(process.execPath, ['build.cjs'], {stdio: 'inherit'});

// Credenciales con forma válida pero inútiles fuera de este equipo.
const bindings = {
  HUB_GOOGLE_CLIENT_ID: 'local-dev.apps.googleusercontent.com',
  HUB_USERS: JSON.stringify([null, accounts[1].email]),
  WA_NUMBERS: '51900000001,51900000002',
};
// Wrangler se ejecuta con Node, sin shell intermedia, para poder detenerlo por completo.
const wrangler = join('node_modules', 'wrangler', 'bin', 'wrangler.js');
const server = spawn(
  process.execPath,
  [
    wrangler,
    ...['pages', 'dev', 'dist/site', '--d1', 'WA_DB', '--port', String(port)],
    // Igual que en producción: las funciones usan fetch con redirect: 'error'.
    '--compatibility-flags=fetch_redirect_error',
    // Sin shell, cada argumento llega intacto, también el JSON de HUB_USERS.
    ...Object.entries(bindings).flatMap(([key, value]) => ['--binding', key + '=' + value]),
  ],
  {stdio: 'inherit'},
);
const stop = () => {
  // En Windows hay que cerrar todo el árbol: Wrangler y su proceso workerd.
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], {stdio: 'ignore'});
    } catch {}
  } else server.kill();
  process.exit();
};
process.on('SIGINT', stop);
server.on('exit', (code) => process.exit(code ?? 0));

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      // Esta petición también crea las tablas en la base local.
      if ((await fetch(origin + '/api/hub/auth')).ok) return;
    } catch {}
    await sleep(1000);
  }
  throw Error('El servidor local no respondió en dos minutos');
}

function localDatabase() {
  const folder = join('.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const files = existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith('.sqlite'))
        .map((name) => join(folder, name))
    : [];
  if (!files.length) throw Error('No se encontró la base D1 local en ' + folder);
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

// Crea las dos cuentas aprobadas y una sesión de 12 horas para la elegida.
function createSession() {
  const db = new DatabaseSync(localDatabase());
  try {
    for (const sql of schema) db.exec(sql);
    const upsert = db.prepare(`INSERT INTO hub_accounts(advisor,email,subject) VALUES (?,?,?)
      ON CONFLICT(advisor) DO UPDATE SET email=excluded.email,subject=excluded.subject,revoked=0`);
    for (const {advisor, email, subject} of accounts) upsert.run(advisor, email, subject);
    const token = randomBytes(32).toString('hex');
    const hash = createHash('sha256').update(token).digest('hex');
    const {subject} = accounts[admin ? 1 : 0];
    db.prepare('INSERT INTO hub_sessions(hash,subject,expires) VALUES (?,?,?)').run(
      hash,
      subject,
      Date.now() + 12 * 3600000,
    );
    return token;
  } finally {
    db.close();
  }
}

function chromePath() {
  const candidates = {
    win32: [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ],
    linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  };
  return (candidates[process.platform] || []).find((path) => existsSync(path));
}

// Un perfil propio evita mezclar esta sesión con tu navegador habitual.
async function openHub(token) {
  const browser = chromePath();
  if (!browser) return false;
  const debugPort = 9339;
  spawn(
    browser,
    [
      `--remote-debugging-port=${debugPort}`,
      '--user-data-dir=' + join(process.cwd(), '.wrangler', 'hub-browser'),
      '--no-first-run',
      'about:blank',
    ],
    {stdio: 'ignore', detached: true},
  ).unref();
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(250);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      page = targets.find((target) => target.type === 'page');
    } catch {}
  }
  if (!page) return false;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  let id = 0;
  const send = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      socket.addEventListener('message', function reply(event) {
        if (JSON.parse(event.data).id !== n) return;
        socket.removeEventListener('message', reply);
        resolve();
      });
      socket.send(JSON.stringify({id: n, method, params}));
    });
  await send('Network.setCookie', {
    name: '__Host-synpla-hub',
    value: token,
    url: origin + '/',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
  });
  await send('Page.navigate', {url: origin + '/hub/#finanzas'});
  socket.close();
  return true;
}

try {
  await waitForServer();
  const token = createSession();
  const who = admin ? 'Darío (administrador)' : 'Ian (socio)';
  if (openBrowser && (await openHub(token))) {
    console.log(`\nHub local abierto como ${who} en ${origin}/hub/#finanzas`);
  } else {
    console.log(
      `\nSesión local de ${who}. En ${origin}/hub/ abre DevTools > Application > Cookies`,
    );
    console.log(`y crea la cookie __Host-synpla-hub con el valor:\n${token}\n`);
  }
  console.log('Los datos son locales y ficticios. Ctrl+C detiene el servidor.\n');
} catch (error) {
  console.error('\n' + error.message);
  stop();
}
