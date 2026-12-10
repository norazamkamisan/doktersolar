// Vercel Function: hot leads from the claude.ai Marketing app.
//   GET  /api/lead-inbox                          → { configured, leads } (rows not yet imported)
//   POST /api/lead-inbox { done: [{ row, key, projectId }] } → marks those rows Imported
// Admins only (behind the site login). Setup: set LEAD_INBOX_SHEET_ID to the Marketing lead
// sheet's id and share that sheet with the service account's email as Editor.
import { driveConfig, readSheet, writeSheet } from '../server/drive-store.mjs';
import { INBOX_RANGE, INBOX_TAB, leadNotes, parseInbox, projectIdFor } from '../server/lead-inbox.mjs';
import { SIGNED_OUT, currentAdmin, json, sessionOf } from '../server/auth.mjs';

function setup() {
  const sheetId = process.env.LEAD_INBOX_SHEET_ID?.trim();
  if (!sheetId) return { configured: false };
  const cfg = driveConfig();
  if (!cfg) return { configured: false };
  return { configured: true, cfg, sheetId };
}

async function guard(request) {
  const me = await sessionOf(request);
  if (!me) return { res: json(401, SIGNED_OUT) };
  if (me.role !== 'admin') return { res: json(403, { error: 'Only admins can take in Marketing leads.' }) };
  try {
    if (!(await currentAdmin(request))) return { res: json(401, SIGNED_OUT) };
    return { conf: setup() };
  } catch (err) {
    return { res: json(500, { error: err.message }) };
  }
}

export async function GET(request) {
  const { res, conf } = await guard(request);
  if (res) return res;
  if (!conf.configured) return json(200, { configured: false, leads: [] });
  try {
    const leads = parseInbox(await readSheet(conf.cfg, conf.sheetId, INBOX_RANGE)).map((l) => ({ ...l, projectId: projectIdFor(l.key), notes: leadNotes(l) }));
    return json(200, { configured: true, leads }, { 'Cache-Control': 'no-store' });
  } catch (err) {
    return json(502, { configured: true, error: err.message });
  }
}

export async function POST(request) {
  const { res, conf } = await guard(request);
  if (res) return res;
  if (!conf.configured) return json(400, { error: 'Lead inbox is not set up.' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Bad request.' });
  }
  const done = Array.isArray(body?.done) ? body.done.slice(0, 200) : [];
  let marked = 0;
  try {
    const rows = await readSheet(conf.cfg, conf.sheetId, `'${INBOX_TAB}'!A2:A`);
    const now = new Date().toISOString();
    for (const d of done) {
      const row = Number(d?.row);
      // only touch the row if it still holds the same lead (rows can move if someone edits the sheet)
      if (!Number.isInteger(row) || row < 2 || String(rows[row - 2]?.[0] ?? '').trim() !== String(d.key ?? '').trim()) continue;
      await writeSheet(conf.cfg, conf.sheetId, `'${INBOX_TAB}'!L${row}:N${row}`, [['Imported', projectIdFor(d.key), now]]);
      marked++;
    }
    return json(200, { ok: true, marked });
  } catch (err) {
    return json(502, { error: err.message, marked });
  }
}
