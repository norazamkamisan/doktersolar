// Hot leads handed over by the claude.ai Marketing app (pure functions, tested in
// tests/lead-inbox.test.mjs). The Marketing app appends rows to the "DokterSolar Inbox" tab of
// its lead Google Sheet; api/lead-inbox.js reads them and marks the ones this app has taken in.
//
// Columns A–N: Lead key, Sent on, Name, Phone, Email, Address / area, Monthly bill (RM),
// TNB bill link, Landing page, Why hot, Message, Status, DokterSolar project, Updated.

export const INBOX_TAB = 'DokterSolar Inbox';
export const INBOX_RANGE = `'${INBOX_TAB}'!A2:N`;

const s = (v) => String(v ?? '').trim();

/** Project id for a lead key, so re-imports update the same project instead of duplicating it. */
export const projectIdFor = (key) => 'mk-' + s(key).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 60);

const httpsOnly = (u) => (/^https:\/\//i.test(s(u)) ? s(u) : '');
const money = (v) => {
  const n = Number(s(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};

/** Sheet rows → leads waiting to be taken in (status New, or anything not yet Imported). */
export function parseInbox(rows) {
  return (rows || [])
    .map((r, i) => ({
      row: i + 2,
      key: s(r[0]),
      sentOn: s(r[1]),
      name: s(r[2]),
      phone: s(r[3]),
      email: s(r[4]),
      address: s(r[5]),
      monthlyBill: money(r[6]),
      billLink: httpsOnly(r[7]),
      page: s(r[8]),
      reason: s(r[9]),
      message: s(r[10]),
      status: s(r[11]),
      projectId: s(r[12]),
    }))
    .filter((l) => l.key && (l.name || l.phone || l.email) && !/^imported$/i.test(l.status));
}

/** The notes written on the DokterSolar project for a lead. */
export function leadNotes(l) {
  return [
    `Source: Marketing hot lead${l.page ? ` (${l.page})` : ''}${l.sentOn ? `, ${l.sentOn}` : ''}`,
    l.reason && `Why hot: ${l.reason}`,
    l.message && `Message: ${l.message}`,
    l.billLink ? `TNB bill: ${l.billLink}` : 'TNB bill: not received yet (Marketing is asking for it on WhatsApp)',
  ]
    .filter(Boolean)
    .join('\n');
}
