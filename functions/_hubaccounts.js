export const accountsSchema = 'CREATE TABLE IF NOT EXISTS hub_accounts (advisor INTEGER PRIMARY KEY CHECK(advisor IN (0,1)), email TEXT NOT NULL UNIQUE, subject TEXT NOT NULL UNIQUE, revoked INTEGER NOT NULL DEFAULT 0)';
const emailPattern = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/;
export const validEmail = email => typeof email === 'string' && email.length <= 254 && emailPattern.test(email);

export function configuration(env) {
  const clientId = env.HUB_GOOGLE_CLIENT_ID;
  if (!env.WA_DB || typeof clientId !== 'string' || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) return;
  let slots;
  try { slots=JSON.parse(env.HUB_USERS); } catch { return; }
  if (!Array.isArray(slots) || slots.length !== 2 || !validEmail(slots[1]) ||
      (slots[0] !== null && !validEmail(slots[0]))) return;
  const emails=slots.map(s=>s?.toLowerCase()??null);
  if (emails[0] === emails[1]) return;
  return {clientId,emails};
}
