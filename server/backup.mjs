// Daily copy of the data file, kept in the owner's Google Drive (DIR-004 M4).
//
// Saved as the owner through the same Google connection as site visit photos (Settings → Photos),
// because the service account that edits the data file can't own files. Scope drive.file: the app
// only sees what it created. One file a day, "doktersolar-data-<yyyy-mm-dd>.json", in a
// "DokterSolar backups" folder; the newest KEEP files stay, older ones go to the Drive bin
// (recoverable there for 30 days). The Google connection's refresh token is left out of the copy.
import { API, FOLDER, UPLOAD, api, createFolder, findOne } from './google-photos.mjs';

export const KEEP = 30;
const FOLDER_NAME = 'DokterSolar backups';

/** Today's date in Malaysia (yyyy-mm-dd), so a run just after midnight there names the right day. */
export const backupDate = (now = Date.now()) => new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);

/** The data file as saved in a backup: everything except the Google connection's token. */
export function backupText(data) {
  // eslint-disable-next-line no-unused-vars
  const { google, ...rest } = data;
  return JSON.stringify(rest);
}

async function folder(cfg, google) {
  const found = await findOne(cfg, google, `mimeType='${FOLDER}' and appProperties has { key='ds' and value='backups' } and trashed=false`);
  return found?.id ?? createFolder(cfg, google, FOLDER_NAME, null, { ds: 'backups' });
}

/** Save (or replace) the copy for `date`; returns its file name. */
export async function saveBackup(cfg, google, text, date) {
  const name = `doktersolar-data-${date}.json`;
  const existing = await findOne(cfg, google, `appProperties has { key='ds' and value='backup' } and appProperties has { key='dsDate' and value='${date}' } and trashed=false`);
  const boundary = `ds${Math.random().toString(36).slice(2)}`;
  const meta = existing ? {} : { name, mimeType: 'application/json', parents: [await folder(cfg, google)], appProperties: { ds: 'backup', dsDate: date } };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
  const url = existing ? `${UPLOAD}/files/${existing.id}?uploadType=multipart&fields=id` : `${UPLOAD}/files?uploadType=multipart&fields=id`;
  await api(cfg, google, url, { method: existing ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  return name;
}

/** Move all but the newest `keep` backups to the bin; returns how many were moved. */
export async function pruneBackups(cfg, google, keep = KEEP) {
  const q = `appProperties has { key='ds' and value='backup' } and trashed=false`;
  const res = await api(cfg, google, `${API}/files?${new URLSearchParams({ q, fields: 'files(id,appProperties)', pageSize: '200', spaces: 'drive' })}`);
  const files = ((await res.json()).files ?? []).sort((a, b) => String(b.appProperties?.dsDate).localeCompare(String(a.appProperties?.dsDate)));
  const old = files.slice(keep);
  for (const f of old) {
    await api(cfg, google, `${API}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  }
  return old.length;
}
