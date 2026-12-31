import { useEffect, useState } from 'react';
import { Loader2, PenLine } from 'lucide-react';
import type { Project, Settings } from '../types';
import { shareFragment } from '../lib/api';
import { createQuote, listQuotes, type ClientQuote } from '../lib/clientQuotes';
import { quoteFor } from '../lib/proposal';
import { updateProject } from '../lib/store';
import QuoteList from './QuoteList';

/** Proposal tab: make a link where the customer reads this proposal and signs it. */
export default function SolarSignCard({ project: p, settings }: { project: Project; settings: Settings }) {
  const [quotes, setQuotes] = useState<ClientQuote[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const price = quoteFor(p, settings).netPrice;

  useEffect(() => {
    let alive = true;
    listQuotes().then(
      (r) => alive && setQuotes(r.quotes.filter((q) => q.projectId === p.id && q.kind === 'solar')),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [p.id]);

  const make = async () => {
    setBusy(true);
    setError('');
    try {
      const q = await createQuote({ kind: 'solar', projectId: p.id, expect: Math.round(price * 100) / 100, snapshot: await shareFragment(p, settings), validDays: 30 });
      setQuotes((x) => [q, ...x]);
      if (['Lead', 'Designing'].includes(p.status)) updateProject(p.id, { status: 'Proposal Sent', proposalSentAt: new Date().toISOString() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const live = quotes.filter((q) => q.status !== 'cancelled');
  const stale = live.some((q) => q.status === 'open' && Math.abs(q.total - price) > 0.01);
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium text-slate-900">Customer signature</p>
          <p className="text-sm text-slate-500">The customer reads this proposal and signs on their phone. When they sign, the project becomes Won.</p>
        </div>
        <button type="button" className="btn-primary" onClick={make} disabled={busy || p.systemKw <= 0}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} {live.length ? 'Make a new link' : 'Make signing link'}
        </button>
      </div>
      {stale && <p className="text-sm text-amber-800">The price has changed since a link below was made. Cancel the old one and make a new link.</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {live.length > 0 && <QuoteList quotes={live} onChange={(q) => setQuotes((x) => x.map((y) => (y.id === q.id ? q : y)))} />}
    </div>
  );
}
