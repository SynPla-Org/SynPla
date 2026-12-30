import {reply} from '../../_contact.js';
import {requireHubUser, requireStaffUser} from '../../_hubauth.js';
import {readJSON, date, text, uuid} from '../../_hubdata.js';
import {ensureSchema} from '../../_schema.js';

// El encargo tiene su propio contenido compartible. Ningún enlace al CRM, precios o repositorios.
const fields = 'id,staffId,title,brief,due,status,version';
const active = 'EXISTS (SELECT 1 FROM hub_staff WHERE id=? AND revoked=0)';
const order = " ORDER BY status='done',due='',due,title,id";
const invalid = () => reply(400, {error: 'invalid'});
const conflict = () => reply(409, {error: 'conflict'});
const ok = (row) => (row ? reply(200, {ok: true}) : conflict());

function valid(item, progress) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const keys = progress ? ['id', 'status', 'version'] : fields.split(',');
  if (Object.keys(item).length !== keys.length || !keys.every((key) => Object.hasOwn(item, key)))
    return false;
  if (
    !uuid(item.id) ||
    !Number.isSafeInteger(item.version) ||
    item.version < 0 ||
    !['pending', 'active', 'done'].includes(item.status)
  )
    return false;
  if (progress) return item.version > 0;
  return (
    uuid(item.staffId) &&
    text(item.title, 100) &&
    !!item.title.trim() &&
    text(item.brief, 900) &&
    date(item.due)
  );
}

async function list(db, staff) {
  if (staff) {
    const rows = await db
      .prepare(
        'SELECT ' + fields + ' FROM hub_photo_assignments WHERE staffId=? AND ' + active + order,
      )
      .bind(staff.id, staff.id)
      .all();
    return reply(200, {members: [], assignments: rows.results});
  }
  const [members, assignments] = await db.batch([
    db.prepare('SELECT id,name FROM hub_staff WHERE revoked=0 ORDER BY name,id'),
    db.prepare('SELECT ' + fields + ' FROM hub_photo_assignments' + order),
  ]);
  return reply(200, {members: members.results, assignments: assignments.results});
}

async function save(db, item) {
  const {id, staffId, title, brief, due, status, version} = item;
  const values = [staffId, title.trim(), brief.trim(), due, status];
  if (!version) {
    return ok(
      await db
        .prepare(
          'INSERT INTO hub_photo_assignments (id,staffId,title,brief,due,status) SELECT ?,?,?,?,?,? WHERE ' +
            active +
            ' ON CONFLICT(id) DO NOTHING RETURNING id',
        )
        .bind(id, ...values, staffId)
        .first(),
    );
  }
  return ok(
    await db
      .prepare(
        'UPDATE hub_photo_assignments SET staffId=?,title=?,brief=?,due=?,status=?,version=version+1 ' +
          'WHERE id=? AND version=? AND ' +
          active +
          ' RETURNING id',
      )
      .bind(...values, id, version, staffId)
      .first(),
  );
}

export async function onRequest(ctx) {
  const {request, env} = ctx;
  const method = request.method;
  if (!['GET', 'POST', 'PATCH'].includes(method))
    return reply(405, {error: 'method'}, {Allow: 'GET, POST, PATCH'});
  const origin = request.headers.get('Origin');
  if (
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    ((method !== 'GET' || origin !== null) && origin !== new URL(request.url).origin) ||
    request.headers.get('X-Synpla-Hub') !== '1'
  )
    return reply(403, {error: 'origin'});
  try {
    const db = env.WA_DB;
    await ensureSchema(db);
    const advisor = await requireHubUser(ctx);
    const staff = advisor ? null : await requireStaffUser(ctx);
    if (!advisor && !staff) return reply(401, {error: 'unauthorized'});
    if (method === 'GET') return await list(db, staff);
    const progress = method === 'PATCH';
    if (progress ? !staff : !advisor) return reply(403, {error: 'forbidden'});
    const {body, error} = await readJSON(request, 8192);
    if (error) return error;
    if (!valid(body, progress)) return invalid();
    body.id = body.id.toLowerCase();
    if (!progress) return await save(db, {...body, staffId: body.staffId.toLowerCase()});
    // El id del integrante proviene de la sesión. Un encargo reasignado o ajeno
    // responde igual que uno inexistente o con una versión anterior.
    return ok(
      await db
        .prepare(
          'UPDATE hub_photo_assignments SET status=?,version=version+1 WHERE id=? AND version=? AND staffId=? AND ' +
            active +
            ' RETURNING id',
        )
        .bind(body.status, body.id, body.version, staff.id, staff.id)
        .first(),
    );
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
