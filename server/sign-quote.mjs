// The customer's side of a quotation: /api/sign, rewritten to api/quotes.js in vercel.json (the Hobby
// plan allows 12 functions, so both sides share one). Public (middleware.js lets it through): the
// 64-character token in the link is the key, sent in the body so it never appears in a server log.
//   POST /api/sign { token, op: 'view' }                                   → what the page shows
//   POST /api/sign { token, op: 'sign', name, agree, hash, signature }     → signed
//   POST /api/sign { token, op: 'decline', reason }                        → declined
import { driveConfig, readFile, writeFile } from './drive-store.mjs';
import { parseData } from './data-merge.mjs';
import { json } from './auth.mjs';
import { answer, customerView, findByToken } from './client-quotes.mjs';
import { saveQuoteChange } from './quote-store.mjs';

const NOT_VALID = { error: 'This link is not valid. Please ask us for a new one.' };

export const CUSTOMER_OPS = ['view', 'sign', 'decline'];

export async function customerPost(body) {
  try {
    if (!/^[0-9a-f]{64}$/.test(String(body.token ?? ''))) return json(404, NOT_VALID);
    const cfg = driveConfig();
    if (!cfg) return json(503, { error: 'Not available right now. Please try again later.' });
    if (body.op === 'view') {
      const data = parseData(await readFile(cfg));
      const q = findByToken(data, body.token);
      return q ? json(200, customerView(q, data.settings)) : json(404, NOT_VALID);
    }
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
