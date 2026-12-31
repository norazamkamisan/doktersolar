// Quotations customers sign (api/quotes.js for staff, api/sign.js for the customer).
export interface QuoteLine {
  name: string;
  qty: number;
  unit: string;
  amount: number;
}
export type QuoteState = 'open' | 'signed' | 'declined' | 'cancelled' | 'expired';

export interface ClientQuote {
  id: string;
  no: string;
  kind: 'om' | 'solar' | 'service';
  status: QuoteState;
  client: string;
  phone: string;
  address: string;
  title: string;
  items: QuoteLine[];
  total: number;
  pay: 'full' | 'monthly';
  months: number;
  monthly: number;
  company: string;
  projectId: string;
  visitDate: string;
  validUntil: string;
  createdAt: string;
  createdBy: string;
  link: string;
  signedBy?: string;
  signedAt?: string;
  reply?: string;
}

export interface Catalog {
  plans: Record<string, { name: string; acVisits: number; full: number[]; monthly: number[] }>;
  oneOff: Record<string, { name: string; price: number; unit: string }>;
  extraAc: { wall: number; cassette: number };
  extraMonthly: number;
}

/** What the customer's page gets. `signature` is pen strokes on a 600 × 200 box: [x, y, x, y, …] each. */
export interface CustomerQuote {
  no: string;
  kind: ClientQuote['kind'];
  status: QuoteState;
  date: string;
  client: string;
  address: string;
  title: string;
  items: QuoteLine[];
  total: number;
  pkg: string;
  pay: ClientQuote['pay'];
  months: number;
  monthly: number;
  visitDate: string;
  validUntil: string;
  terms: string;
  snapshot: string;
  hash: string;
  company: { name: string; address: string; phone: string; email: string };
  signedBy: string;
  signedAt: string;
  signature: number[][] | null;
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) throw new Error(out?.error ?? 'Not available here. Use the deployed site.');
  return out as T;
}

export const listQuotes = () => call<{ quotes: ClientQuote[]; catalog: Catalog }>('/api/quotes');
export const createQuote = (body: Record<string, unknown>) => call<{ quote: ClientQuote }>('/api/quotes', { op: 'create', ...body }).then((r) => r.quote);
export const cancelQuote = (id: string) => call<{ quote: ClientQuote }>('/api/quotes', { op: 'cancel', id }).then((r) => r.quote);
export const signCall = (token: string, body: Record<string, unknown>) => call<CustomerQuote>('/api/sign', { token, ...body });

/** Always two decimals: what is quoted is what is paid. */
export const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** yyyy-mm-dd → 6/1/2027 */
export const dmy = (d: string) => d.split('-').reverse().map(Number).join('/');
export const when = (iso: string) => new Date(iso).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' });

export function whatsappUrl(q: ClientQuote): string {
  let p = q.phone.replace(/\D/g, '');
  if (p.startsWith('0')) p = `6${p}`;
  const text = `Salam ${q.client}. Ini sebut harga ${q.no} (${q.title}) daripada ${q.company}. Boleh semak, dan kalau setuju terus tandatangan di sini: ${q.link}`;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
