// Vercel Function: quotations for customers to sign (staff side, behind the site login).
//   GET  /api/quotes                       → { quotes, catalog }
//   POST /api/quotes { op: 'create', … }   → { quote }   prices are worked out on the server
//   POST /api/quotes { op: 'cancel', id }  → { quote }
// Salespeople see and make only their own. The customer's side is api/sign.js.
import { driveConfig, readFile, writeFile } from '../server/drive-store.mjs';
import { parseData } from '../server/data-merge.mjs';
import { SIGNED_OUT, json, sessionOf, stillValid, whoIs } from '../server/auth.mjs';
import { canSeeQuote, cancelQuote, catalog, makeQuote, staffView } from '../server/client-quotes.mjs';
import { saveQuoteChange } from '../server/quote-store.mjs';

async function open(request) {
  const me = await sessionOf(request);
  if (!me) return { res: json(401, SIGNED_OUT) };
  const cfg = driveConfig();
  if (!cfg) return { res: json(503, { error: 'Google Drive storage is not set up.' }) };
  return { me, cfg };
}

export async function GET(request) {
  try {
    const { res, me, cfg } = await open(request);
    if (res) return res;
    const data = parseData(await readFile(cfg));
    if (!stillValid(me, data)) return json(401, SIGNED_OUT);
    const quotes = (data.quotes ?? []).filter((q) => canSeeQuote(q, me)).map((q) => staffView(q));
    return json(200, { quotes: quotes.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), catalog: catalog() });
  } catch (err) {
    return json(502, { error: err.message });
  }
}

export async function POST(request) {
  try {
    const { res, me, cfg } = await open(request);
    if (res) return res;
    const body = await request.json().catch(() => null);
    if (!body || !['create', 'cancel'].includes(body.op)) return json(400, { error: 'Bad request.' });
    const origin = new URL(request.url).origin;
    const quote = await saveQuoteChange({ read: () => readFile(cfg), write: (t) => writeFile(cfg, t) }, (data) => {
      if (!stillValid(me, data)) throw Object.assign(new Error(SIGNED_OUT.error), { status: 401 });
      const by = whoIs(me, data);
      if (body.op === 'cancel') return cancelQuote(data, body.id, me, by);
      const q = makeQuote(data, body, me, { origin, by });
      return { data: { ...data, savedAt: q.createdAt, quotes: [...(data.quotes ?? []), q] }, quote: q };
    });
    return json(200, { quote: staffView(quote) });
  } catch (err) {
    return json(err.status ?? 502, { error: err.message });
  }
}
