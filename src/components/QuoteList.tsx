import { useState } from 'react';
import { Copy, ExternalLink, MessageCircle } from 'lucide-react';
import { cancelQuote, dmy, rm, whatsappUrl, when, type ClientQuote, type QuoteState } from '../lib/clientQuotes';
import { useMe } from '../lib/sync';

const LABEL: Record<QuoteState, [string, string]> = {
  open: ['Waiting for customer', 'bg-amber-50 text-amber-800 ring-amber-200'],
  signed: ['Signed', 'bg-emerald-50 text-emerald-700 ring-emerald-200'],
  declined: ['Declined', 'bg-red-50 text-red-700 ring-red-200'],
  expired: ['Expired', 'bg-slate-100 text-slate-700 ring-slate-200'],
  cancelled: ['Cancelled', 'bg-slate-100 text-slate-500 ring-slate-200'],
};

/** Quotations with their status, and the buttons to send, open or cancel each one. */
export default function QuoteList({ quotes, onChange }: { quotes: ClientQuote[]; onChange: (q: ClientQuote) => void }) {
  const me = useMe();
  const [copied, setCopied] = useState('');
  const [sure, setSure] = useState('');
  const [error, setError] = useState('');

  const copy = async (q: ClientQuote) => {
    try {
      await navigator.clipboard.writeText(q.link);
      setCopied(q.id);
      setTimeout(() => setCopied(''), 2500);
    } catch {
      window.prompt('Copy this link:', q.link);
    }
  };
  const cancel = async (q: ClientQuote) => {
    if (sure !== q.id) return setSure(q.id);
    setSure('');
    setError('');
    try {
      onChange(await cancelQuote(q.id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      {error && <p className="mb-3 text-sm text-red-600" role="alert">{error}</p>}
      <ul className="card divide-y divide-slate-100">
        {quotes.map((q) => {
          const [label, tone] = LABEL[q.status];
          return (
            <li key={q.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {q.no} · {q.client}
                  </p>
                  <p className="text-sm text-slate-600">
                    {q.title} · <span className="tabular-nums">{rm(q.total)}</span>
                    {q.pay === 'monthly' && ` (${rm(q.monthly)} x ${q.months} months)`}
                  </p>
                  <p className="text-xs text-slate-500">
                    {q.status === 'signed'
                      ? `Signed by ${q.signedBy}, ${when(q.signedAt!)}`
                      : `Made ${when(q.createdAt)} · valid until ${dmy(q.validUntil)}`}
                    {q.visitDate && ` · visit ${dmy(q.visitDate)}`}
                  </p>
                  {q.reply && <p className="mt-1 text-sm text-slate-700">Customer: {q.reply}</p>}
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tone}`}>{label}</span>
              </div>
              {q.status !== 'cancelled' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {q.status === 'open' && (
                    <>
                      <a className="btn-primary !py-1.5" href={whatsappUrl(q)} target="_blank" rel="noreferrer">
                        <MessageCircle className="h-4 w-4" /> WhatsApp to customer
                      </a>
                      <button type="button" className="btn-secondary !py-1.5" onClick={() => copy(q)}>
                        <Copy className="h-4 w-4" /> {copied === q.id ? 'Link copied' : 'Copy link'}
                      </button>
                    </>
                  )}
                  <a className="btn-secondary !py-1.5" href={q.link} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" /> {q.status === 'signed' ? 'Signed copy' : 'See what the customer sees'}
                  </a>
                  {(q.status !== 'signed' || me.role === 'admin') && (
                    <button type="button" className="btn-ghost !py-1.5" onClick={() => cancel(q)}>
                      {sure === q.id ? `Yes, cancel ${q.no}` : 'Cancel'}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
