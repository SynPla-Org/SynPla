import {spawnSync} from 'node:child_process';

const {BEFORE, GITHUB_EVENT_NAME, GITHUB_SHA, AP_WEBHOOK, AP_KEY} = process.env;

// Si el push abarca más historial del disponible, sincronizar por precaución.
if (GITHUB_EVENT_NAME === 'push' && /^[0-9a-f]{40}$/.test(BEFORE)) {
  const diff = spawnSync('git', ['diff', '--quiet', BEFORE, 'HEAD', '--', 'index.html']);
  if (diff.status === 0) {
    console.log('El HTML no cambió. Se omite la sincronización.');
    process.exit(0);
  }
}

if (!AP_WEBHOOK || !AP_KEY) {
  console.log('::warning::Falta configurar la conexión de Activepieces en production.');
  process.exit(0);
}

try {
  const url = new URL(AP_WEBHOOK);
  if (
    url.origin !== 'https://cloud.activepieces.com' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/api\/v1\/webhooks\/[\w-]+$/.test(url.pathname)
  ) {
    throw new Error('Destino inválido');
  }
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/json', 'X-Synpla-Key': AP_KEY},
    body: JSON.stringify({event: 'portfolio.deployed', revision: GITHUB_SHA}),
  });
  if (!response.ok) throw new Error('Solicitud rechazada');
  console.log('Activepieces recibió el aviso. Revisa la ejecución en Workflows.');
} catch {
  // No imprimir la excepción porque podría incluir el webhook.
  console.log(
    '::warning::La web se publicó, pero falló el aviso a Activepieces. Revisa la conexión y vuelve a iniciar el flujo desde Actions.',
  );
}
