export class ApiError extends Error {
  constructor(
    public status: number,
    public body: {error: string; email?: string; staffOnly?: boolean},
  ) {
    super(
      status === 409 && body.error === 'linked'
        ? 'El proyecto y la cotización vinculada deben conservar el mismo cliente.'
        : status === 409
          ? 'El registro cambió. Actualiza el panel y vuelve a intentarlo.'
          : status === 400
            ? 'Revisa los campos y vuelve a intentarlo.'
            : status === 401
              ? 'Tu sesión caducó. Vuelve a entrar.'
              : status === 403
                ? 'No pudimos autorizar tu cuenta. Vuelve a iniciar sesión con Google.'
                : status === 429
                  ? 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.'
                  : 'No pudimos conectar con SYNPLA Hub. Vuelve a intentarlo.',
    );
  }
}
export async function api<T>(
  path:
    | 'auth'
    | 'staff'
    | 'data'
    | 'mail'
    | 'finance'
    | 'github'
    | `github?repo=${string}`
    | `analitica?days=${7 | 30}`,
  method = 'GET',
  body?: object,
): Promise<T> {
  const res = await fetch('/api/hub/' + path, {
    method,
    headers: {'X-Synpla-Hub': '1', 'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(path === 'mail' ? 32000 : 18000),
  }).catch(() => {
    throw new ApiError(0, {error: 'offline'});
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result) throw new ApiError(res.status, result || {error: 'offline'});
  return result;
}
export const readable = (e: unknown) =>
  e instanceof Error ? e.message : 'Ocurrió un error. Inténtalo de nuevo.';
