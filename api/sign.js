// Vercel Function: the customer's side of a quotation. Public (middleware.js lets it through): the
// 64-character token in the link is the key, sent in the body so it never appears in a server log.
//   POST /api/sign { token, op: 'view' }                                   → what the page shows
//   POST /api/sign { token, op: 'sign', name, agree, hash, signature }     → signed
//   POST /api/sign { token, op: 'decline', reason }                        → declined
import { driveConfig, readFile, writeFile } from '../server/drive-store.mjs';
import { parseData } from '../server/data-merge.mjs';
import { json } from '../server/auth.mjs';
import { answer, customerView, findByToken } from '../server/client-quotes.mjs';
import { saveQuoteChange } from '../server/quote-store.mjs';

const NOT_VALID = { error: 'This link is not valid. Please ask us for a new one.' };

export async function POST(request) {
  try {
    const text = await request.text();
    if (text.length > 200_000) return json(413, { error: 'Too large.' });
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      /* handled below */
    }
    if (!body || typeof body !== 'object') return json(400, { error: 'Bad request.' });
    if (!/^[0-9a-f]{64}$/.test(String(body.token ?? ''))) return json(404, NOT_VALID);
    const cfg = driveConfig();
    if (!cfg) return json(503, { error: 'Not available right now. Please try again later.' });
    if (body.op === 'view') {
      const data = parseData(await readFile(cfg));
      const q = findByToken(data, body.token);
      return q ? json(200, customerView(q, data.settings)) : json(404, NOT_VALID);
    }
    if (body.op !== 'sign' && body.op !== 'decline') return json(400, { error: 'Bad request.' });
    let settings = null;
    const q = await saveQuoteChange({ read: () => readFile(cfg), write: (t) => writeFile(cfg, t) }, (data) => {
      settings = data.settings;
      return answer(data, body);
    });
    return json(200, customerView(q, settings));
  } catch (err) {
    if (err.status) return json(err.status, { error: err.message });
    console.error('sign failed', err.message);
    return json(502, { error: 'Could not save just now. Please try again.' });
  }
}
