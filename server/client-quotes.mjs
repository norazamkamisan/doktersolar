// Quotations the customer signs on their own phone (pure functions, tested in tests/client-quotes.test.mjs).
//
// Kept in the shared data file as `quotes`, apart from projects:
//   { id, no, kind: 'om' | 'solar' | 'service', status: 'open' | 'signed' | 'declined' | 'cancelled',
//     token, company, client, phone, email, address, title, items: [{ name, qty, unit, amount }], total,
//     pay, months, monthly, pkg, extras, projectId, salespersonId, seg, visitDate, validUntil, terms, snapshot,
//     createdAt, createdBy, link, signedBy, signedAt, signature, hash, reply }
//
// A quotation never changes after it is made: a new price or date is a new quotation, so what the
// customer signed is always what is on file. Prices are worked out here, never taken from the browser.
import { createHash, randomBytes } from 'node:crypto';
import { totalPrice, systemText } from './quote-feed.mjs';

const OM_COMPANY = 'Green Magnitude Sdn Bhd';

/** GM Solar & Home Care 2027 (client poster Rev06): full price and monthly price for 1, 2 and 3 years. RM before SST. */
export const PLANS = {
  S: { name: 'Solar Care', acVisits: 0, full: [1600, 3070, 4550], monthly: [141, 137, 136] },
  N: { name: 'Home Care Night', acVisits: 2, full: [2560, 4990, 7430], monthly: [226, 222, 221] },
  D: { name: 'Home Care Day & Night', acVisits: 4, full: [3520, 6910, 10310], monthly: [311, 307, 306] },
};
/** One-off jobs (financial model Rev06). */
export const ONE_OFF = {
  XS: { name: 'Solar O&M, one visit', price: 880, unit: 'visit' },
  XA: { name: 'Aircon chemical service (4 units)', price: 700, unit: 'set' },
  XC: { name: 'CCTV preventive service (4 cameras)', price: 470, unit: 'set' },
};
/** Extra aircon units beyond the 4 included, RM per unit per service. */
export const EXTRA_AC = { wall: 120, cassette: 250 };
/** Paying monthly for extra units costs 5% more, rounded up to a whole RM (financial model Rev06). */
const EXTRA_MONTHLY = 1.05;

export const catalog = () => ({ plans: PLANS, oneOff: ONE_OFF, extraAc: EXTRA_AC, extraMonthly: EXTRA_MONTHLY });

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(num(v) * 100) / 100;
const cut = (v, n) => String(v ?? '').trim().slice(0, n);
const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(String(v ?? ''));
const count = (v, max) => Math.min(max, Math.max(0, Math.floor(num(v))));
const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** Today in Malaysia, yyyy-mm-dd. */
export const today = (now = new Date()) => new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 10);

/** Price an O&M request: a care plan or a one-off job. */
export function priceOm(b) {
  const one = Object.hasOwn(ONE_OFF, String(b.pkg)) ? ONE_OFF[b.pkg] : null;
  if (one) {
    const qty = Math.max(1, count(b.qty, 50));
    return { pkg: b.pkg, title: one.name, pay: 'full', months: 0, monthly: 0, items: [{ name: one.name, qty, unit: one.unit, amount: one.price * qty }], total: one.price * qty };
  }
  const m = /^([SND])([123])$/.exec(String(b.pkg ?? ''));
  if (!m) throw bad('Choose a package.');
  const plan = PLANS[m[1]];
  const years = Number(m[2]);
  const monthlyPay = b.pay === 'monthly';
  const months = years * 12;
  const wall = plan.acVisits ? count(b.extraWall, 50) : 0;
  const cassette = plan.acVisits ? count(b.extraCassette, 50) : 0;
  const base = monthlyPay ? plan.monthly[years - 1] : plan.full[years - 1];
  const extraYear = (n, rate) => n * rate * plan.acVisits;
  // the two kinds are rounded up on their own so every line adds up to the total
  const extra = (n, rate) => (monthlyPay ? Math.ceil((extraYear(n, rate) * EXTRA_MONTHLY) / 12 - 1e-9) * months : extraYear(n, rate) * years);
  const title = `${plan.name}, ${years} year${years > 1 ? 's' : ''}`;
  const items = [{ name: title, qty: 1, unit: 'contract', amount: monthlyPay ? base * months : base }];
  if (wall) items.push({ name: `Extra wall-mounted aircon, ${plan.acVisits} services a year`, qty: wall, unit: 'unit', amount: extra(wall, EXTRA_AC.wall) });
  if (cassette) items.push({ name: `Extra cassette aircon, ${plan.acVisits} services a year`, qty: cassette, unit: 'unit', amount: extra(cassette, EXTRA_AC.cassette) });
  const total = items.reduce((s, i) => s + i.amount, 0);
  return { pkg: b.pkg, title, pay: monthlyPay ? 'monthly' : 'full', months, monthly: monthlyPay ? total / months : 0, items, total };
}

const PREFIX = { om: 'OM', solar: 'PV', service: 'SV' };
export function nextNo(quotes, kind) {
  const top = quotes.filter((q) => q.kind === kind).reduce((n, q) => Math.max(n, Number(String(q.no).replace(/\D/g, '')) || 0), 0);
  return `${PREFIX[kind]}-${String(top + 1).padStart(4, '0')}`;
}

const contentOf = (q) => [q.no, q.company, q.client, q.phone, q.address, q.title, q.items, q.total, q.pay, q.months, q.monthly, q.visitDate, q.validUntil, q.terms, q.snapshot ?? ''];
export const hashOf = (q) => createHash('sha256').update(JSON.stringify(contentOf(q))).digest('hex');

/** Build a new quotation from what the salesperson entered. Throws an Error with `status` when something is missing. */
export function makeQuote(data, body, me, { origin, by, now = new Date() }) {
  const b = body && typeof body === 'object' ? body : {};
  const kind = b.kind;
  if (!Object.hasOwn(PREFIX, String(kind))) throw bad('Choose what to quote.');
  const project = b.projectId ? data.projects.find((p) => p?.id === b.projectId) : null;
  if (b.projectId && (!project || (me.role !== 'admin' && project.salespersonId !== me.userId))) throw bad('This project is not saved yet, or is not yours. Wait for "Saved", then try again.');
  const s = data.settings ?? {};
  const q = {
    kind,
    client: cut(b.client ?? project?.customerName, 200),
    phone: cut(b.phone ?? project?.phone, 60),
    email: cut(b.email ?? project?.email, 120),
    address: cut(b.address ?? project?.address, 500),
    company: kind === 'om' ? OM_COMPANY : cut(s.companyName, 200) || OM_COMPANY,
    pay: 'full',
    months: 0,
    monthly: 0,
    terms: '',
  };
  if (!q.client) throw bad("Enter the customer's name.");
  if (q.phone.replace(/\D/g, '').length < 9) throw bad("Enter the customer's WhatsApp number.");
  if (!q.address) throw bad('Enter the site address.');
  if (b.visitDate && !isDate(b.visitDate)) throw bad('Check the visit date.');
  if (isDate(b.visitDate) && b.visitDate < today(now)) throw bad('The visit date has passed.');

  if (kind === 'om') Object.assign(q, priceOm(b));
  else if (kind === 'service') {
    if (me.role !== 'admin') throw bad('Only an admin can set the price of other work.');
    q.title = cut(b.title, 200);
    q.items = (Array.isArray(b.items) ? b.items : [])
      .slice(0, 50)
      .map((i) => ({ name: cut(i?.name, 500), qty: num(i?.qty) > 0 ? r2(i.qty) : 1, unit: cut(i?.unit, 20) || 'lot', amount: r2(i?.amount) }))
      .filter((i) => i.name);
    if (!q.title) throw bad('Enter the work.');
    if (!q.items.length) throw bad('Add at least one line.');
    if (q.items.some((i) => i.amount < 0)) throw bad('Check the amounts.');
    q.total = r2(q.items.reduce((t, i) => t + i.amount, 0));
    q.terms = cut(b.terms, 3000);
  } else {
    if (!project) throw bad('Open the project first.');
    if (project.bill && project.bill.category !== 'residential' && num(project.monthlyBill) >= 10000) throw bad('A Zero Capex proposal has no purchase price to sign here.');
    const total = r2(Math.max(0, totalPrice(project) - num(project.quote?.discount)));
    if (!(total > 0) || !(num(project.systemKw) > 0)) throw bad('Design the system and set the price first.');
    if (Math.abs(total - num(b.expect)) > 0.01) throw bad('The latest price is not saved yet. Wait for "Saved", then try again.');
    if (!/^#[zd]=[A-Za-z0-9_-]{20,60000}$/.test(String(b.snapshot ?? ''))) throw bad('The proposal could not be attached. Reload the page and try again.');
    q.title = `Solar system ${r2(project.systemKw)} kWp`;
    q.items = [{ name: systemText(project, s) || q.title, qty: 1, unit: 'system', amount: total }];
    q.total = total;
    q.snapshot = b.snapshot;
    q.seg = project.bill && project.bill.category !== 'residential' ? 'ci' : 'res';
    q.kw = r2(project.systemKw);
  }

  const days = Math.min(90, Math.max(1, count(b.validDays, 90) || 14));
  const token = randomBytes(32).toString('hex');
  Object.assign(q, {
    id: randomBytes(8).toString('hex'),
    no: nextNo(data.quotes ?? [], kind),
    status: 'open',
    token,
    projectId: project?.id ?? '',
    salespersonId: me.role === 'admin' ? project?.salespersonId ?? '' : me.userId,
    visitDate: isDate(b.visitDate) ? b.visitDate : '',
    validUntil: today(new Date(now.getTime() + days * 86400e3)),
    createdAt: now.toISOString(),
    createdBy: by,
    link: `${origin}/sign#${token}`,
  });
  q.hash = hashOf(q);
  return q;
}

export const canSeeQuote = (q, me) => me.role === 'admin' || (!!me.userId && q.salespersonId === me.userId);
export const stateOf = (q, now = new Date()) => (q.status === 'open' && q.validUntil < today(now) ? 'expired' : q.status);

/** For the staff list: everything but the proposal copy and the drawn signature. */
export function staffView(q, now) {
  // eslint-disable-next-line no-unused-vars
  const { snapshot, signature, token, hash, ...rest } = q;
  return { ...rest, status: stateOf(q, now) };
}

/** What the customer's link shows: nothing about our staff, costs or other customers. */
export function customerView(q, settings, now) {
  const s = settings ?? {};
  const same = s.companyName && q.company.toLowerCase().startsWith(String(s.companyName).toLowerCase().slice(0, 12));
  return {
    no: q.no, kind: q.kind, status: stateOf(q, now), date: q.createdAt, client: q.client, address: q.address, title: q.title, items: q.items, total: q.total,
    pkg: q.pkg ?? '', pay: q.pay, months: q.months, monthly: q.monthly, visitDate: q.visitDate, validUntil: q.validUntil, terms: q.terms, snapshot: q.snapshot ?? '', hash: q.hash,
    company: { name: q.company, address: same ? s.companyAddress ?? '' : '', phone: same ? s.companyPhone ?? '' : '', email: same ? s.companyEmail ?? '' : q.company === OM_COMPANY ? 'mygreenmag.com' : '' },
    signedBy: q.signedBy ?? '', signedAt: q.signedAt ?? '', signature: q.signature ?? null,
  };
}

/** Pen strokes on a 600 x 200 box, as [[x,y,x,y,…], …] whole numbers. Null when it is not a real signature. */
export function cleanSignature(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 60) return null;
  let points = 0;
  let length = 0;
  const out = [];
  for (const s of raw) {
    if (!Array.isArray(s) || s.length < 4 || s.length % 2 || s.length > 4000) continue;
    const c = s.map((v, i) => (Number.isFinite(v) ? Math.round(Math.min(i % 2 ? 200 : 600, Math.max(0, v))) : NaN));
    if (c.some(Number.isNaN)) return null;
    for (let i = 2; i < c.length; i += 2) length += Math.hypot(c[i] - c[i - 2], c[i + 1] - c[i - 1]);
    points += c.length / 2;
    out.push(c);
  }
  return points >= 5 && points <= 6000 && length >= 60 ? out : null;
}

export const findByToken = (data, token) => (/^[0-9a-f]{64}$/.test(String(token ?? '')) ? (data.quotes ?? []).find((q) => q.token === token) ?? null : null);

/** Apply the customer's answer. Returns the new data; throws an Error with `status` when it is refused. */
export function answer(data, body, now = new Date()) {
  const q = findByToken(data, body?.token);
  if (!q) throw Object.assign(new Error('This link is not valid. Please ask us for a new one.'), { status: 404 });
  const st = stateOf(q, now);
  if (st !== 'open') throw Object.assign(new Error(st === 'signed' ? 'This quotation has already been signed.' : 'This quotation is no longer open. Please contact us.'), { status: 409 });
  let next;
  if (body.op === 'decline') next = { ...q, status: 'declined', reply: cut(body.reason, 1000), answeredAt: now.toISOString() };
  else {
    const name = cut(body.name, 120);
    if (name.length < 3) throw bad('Please enter your full name.');
    if (body.agree !== true) throw bad('Please tick the box to agree.');
    if (body.hash !== q.hash) throw bad('Please open the link again and check the quotation.');
    const signature = cleanSignature(body.signature);
    if (!signature) throw bad('Please sign in the box first.');
    next = { ...q, status: 'signed', signedBy: name, signedAt: now.toISOString(), signature };
  }
  // a signed solar proposal is a sale
  const projects =
    next.status === 'signed' && q.kind === 'solar'
      ? data.projects.map((p) => (p?.id === q.projectId && !['Won', 'Installed'].includes(p.status) ? { ...p, status: 'Won', updatedAt: now.toISOString(), updatedBy: 'customer signature' } : p))
      : data.projects;
  return { data: { ...data, savedAt: now.toISOString(), projects, quotes: data.quotes.map((x) => (x.id === q.id ? next : x)) }, quote: next };
}

/** Withdraw a quotation. A signed one can only be withdrawn by an admin. */
export function cancelQuote(data, id, me, by, now = new Date()) {
  const q = (data.quotes ?? []).find((x) => x.id === id);
  if (!q || !canSeeQuote(q, me)) throw Object.assign(new Error('Quotation not found.'), { status: 404 });
  if (q.status === 'signed' && me.role !== 'admin') throw Object.assign(new Error('Only an admin can cancel a signed quotation.'), { status: 403 });
  const next = { ...q, status: 'cancelled', cancelledAt: now.toISOString(), cancelledBy: by };
  return { data: { ...data, savedAt: now.toISOString(), quotes: data.quotes.map((x) => (x.id === id ? next : x)) }, quote: next };
}
