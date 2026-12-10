// Vercel Function: daily backup of the data file (server/backup.mjs).
//   GET /api/backup   run by Vercel Cron (vercel.json "crons"), once a day
// Vercel sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set in the project's
// environment variables; without it the backup refuses to run. The middleware lets this path through
// without a session, so the secret is the only way in.
import { driveConfig, readFile } from '../server/drive-store.mjs';
import { parseData } from '../server/data-merge.mjs';
import { oauthConfig } from '../server/google-photos.mjs';
import { backupDate, backupText, pruneBackups, saveBackup } from '../server/backup.mjs';
import { json } from '../server/auth.mjs';
import { safeEqual } from '../server/session.mjs';

export async function GET(request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return json(503, { error: 'Backups need CRON_SECRET set in Vercel.' });
  if (!safeEqual(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return json(401, { error: 'Not allowed.' });

  let cfg;
  try {
    cfg = driveConfig();
  } catch (err) {
    return json(500, { error: err.message });
  }
  const oauth = oauthConfig();
  if (!cfg || !oauth) return json(503, { error: 'Google Drive is not fully set up in Vercel.' });
  try {
    const data = parseData(await readFile(cfg));
    if (!data.google?.refreshToken) return json(503, { error: 'Connect Google Drive in Settings → Photos; backups are saved through that connection.' });
    const name = await saveBackup(oauth, data.google, backupText(data), backupDate());
    const trashed = await pruneBackups(oauth, data.google);
    return json(200, { ok: true, name, trashed });
  } catch (err) {
    console.error('DokterSolar backup failed:', err.message);
    return json(502, { error: err.message });
  }
}
