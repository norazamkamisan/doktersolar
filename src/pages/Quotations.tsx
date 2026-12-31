import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Empty, Field, PageHeader } from '../components/ui';
import QuoteList from '../components/QuoteList';
import { createQuote, listQuotes, rm, type Catalog, type ClientQuote } from '../lib/clientQuotes';
import { useProjects } from '../lib/store';
import { useMe } from '../lib/sync';

const BLANK = { projectId: '', client: '', phone: '', email: '', address: '', pkg: 'S1', pay: 'full', qty: '1', extraWall: '0', extraCassette: '0', visitDate: '', validDays: '14', title: '', lines: '', terms: '' };
type Form = typeof BLANK;

/** "300 Seal the roof" → amount 300; a line without an amount is refused by the form. */
function parseLines(text: string) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^(?:RM\s*)?([\d,]+(?:\.\d{1,2})?)\s+(.+)$/i.exec(l);
      return m ? { name: m[2], qty: 1, unit: 'lot', amount: Number(m[1].replace(/,/g, '')) } : null;
    });
}

export default function Quotations() {
  const me = useMe();
  const projects = useProjects();
  const [quotes, setQuotes] = useState<ClientQuote[] | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [kind, setKind] = useState<'om' | 'service'>('om');
  const [f, setF] = useState<Form>(BLANK);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState('');

  useEffect(() => {
    listQuotes().then(
      (r) => {
        setQuotes(r.quotes);
        setCatalog(r.catalog);
      },
      (e) => setError(e.message),
    );
  }, []);

  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const input = (k: keyof Form) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }) });
  const plan = catalog?.plans[f.pkg[0]];
  const isPlan = !!plan && !f.pkg.startsWith('X');
  const matches = useMemo(() => {
    const s = find.trim().toLowerCase();
    return s.length < 2 ? [] : projects.filter((p) => `${p.customerName} ${p.phone}`.toLowerCase().includes(s)).slice(0, 8);
  }, [projects, find]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const lines = parseLines(f.lines);
    if (kind === 'service' && lines.some((l) => !l)) return setError('Start every line with its amount, e.g. "300 Seal the roof around the brackets".');
    setBusy(true);
    try {
      const { lines: _l, ...rest } = f;
      const q = await createQuote({ ...rest, kind, items: kind === 'service' ? lines : undefined });
      setQuotes((x) => [q, ...(x ?? [])]);
      setF(BLANK);
      setFind('');
      document.getElementById('quote-list')?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <PageHeader title="Quotations" subtitle="Make a quotation, send the link by WhatsApp, and the customer signs on their phone. For a new solar system, open the project's Proposal tab." />

      <form onSubmit={submit} className="card mb-6 space-y-4 p-4 sm:p-5">
        {me.role === 'admin' && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="What to quote">
            {(['om', 'service'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind(k)}>
                {k === 'om' ? 'Solar, Aircon & CCTV O&M' : 'Other work (repair, service)'}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="relative sm:col-span-2">
            <Field label="Fill in from a project (optional)" placeholder="Type a name or phone number" value={find} onChange={(e) => setFind(e.target.value)} />
            {matches.length > 0 && !f.projectId && (
              <ul className="card absolute z-10 mt-1 w-full divide-y divide-slate-100 shadow-lg">
                {matches.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                      onClick={() => {
                        set({ projectId: p.id, client: p.customerName, phone: p.phone, email: p.email, address: p.address });
                        setFind(p.customerName);
                      }}
                    >
                      {p.customerName} <span className="text-slate-500">{p.phone}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {f.projectId && (
              <button type="button" className="mt-1 text-xs text-brand-600" onClick={() => (set({ projectId: '' }), setFind(''))}>
                Unlink this project
              </button>
            )}
          </div>
          <Field label="Customer *" required maxLength={200} {...input('client')} />
          <Field label="WhatsApp number *" type="tel" required {...input('phone')} />
          <div className="sm:col-span-2">
            <label className="label" htmlFor="q-addr">Site address *</label>
            <textarea id="q-addr" className="input" rows={2} required maxLength={500} {...input('address')} />
          </div>
        </div>

        {kind === 'om' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="q-pkg">Package *</label>
              <select id="q-pkg" className="input" {...input('pkg')}>
                {catalog &&
                  Object.entries(catalog.plans).map(([c, p]) => (
                    <optgroup key={c} label={p.name}>
                      {p.full.map((v, i) => (
                        <option key={i} value={`${c}${i + 1}`}>
                          {p.name}, {i + 1} year{i ? 's' : ''} · RM{v.toLocaleString('en-MY')} or RM{p.monthly[i]} a month
                        </option>
                      ))}
                    </optgroup>
                  ))}
                {catalog && (
                  <optgroup label="One-off job">
                    {Object.entries(catalog.oneOff).map(([c, o]) => (
                      <option key={c} value={c}>
                        {o.name} · RM{o.price}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            {isPlan ? (
              <div>
                <label className="label" htmlFor="q-pay">Payment</label>
                <select id="q-pay" className="input" {...input('pay')}>
                  <option value="full">Full payment</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
            ) : (
              <Field label="How many" type="number" min={1} max={50} step={1} {...input('qty')} />
            )}
            {isPlan && plan.acVisits > 0 && catalog && (
              <>
                <Field label={`Extra wall-mounted aircon (RM${catalog.extraAc.wall} per service)`} type="number" min={0} max={50} step={1} {...input('extraWall')} />
                <Field label={`Extra cassette aircon (RM${catalog.extraAc.cassette} per service)`} type="number" min={0} max={50} step={1} {...input('extraCassette')} />
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-3">
            <Field label="Work *" maxLength={200} placeholder="e.g. Roof leak repair" {...input('title')} />
            <div>
              <label className="label" htmlFor="q-lines">Price list * (one line each, amount first)</label>
              <textarea id="q-lines" className="input" rows={3} placeholder={'300 Seal the roof around the brackets\n150 Site visit and transport'} {...input('lines')} />
            </div>
            <div>
              <label className="label" htmlFor="q-terms">Conditions (the customer sees this)</label>
              <textarea id="q-terms" className="input" rows={2} maxLength={3000} {...input('terms')} />
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Visit date to agree on (optional)" type="date" {...input('visitDate')} />
          <Field label="Valid for" suffix="days" type="number" min={1} max={90} {...input('validDays')} />
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button className="btn-primary" disabled={busy || !catalog}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {busy ? 'Saving…' : 'Make quotation'}
        </button>
        <p className="text-xs text-slate-500">Nothing is sent yet. The WhatsApp button appears below, and you press send yourself.</p>
      </form>

      <div id="quote-list">
        {quotes?.length ? (
          <>
            <p className="mb-2 text-sm text-slate-500">
              {quotes.filter((q) => q.status === 'signed').length} signed, worth {rm(quotes.filter((q) => q.status === 'signed').reduce((t, q) => t + q.total, 0))}
            </p>
            <QuoteList quotes={quotes} onChange={(q) => setQuotes((x) => (x ?? []).map((y) => (y.id === q.id ? q : y)))} />
          </>
        ) : (
          quotes && <Empty title="No quotations yet">Make the first one above.</Empty>
        )}
      </div>
    </div>
  );
}
