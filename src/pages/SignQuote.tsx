import { FormEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Printer } from 'lucide-react';
import ProposalDocument from '../components/ProposalDocument';
import { DEFAULT_SETTINGS } from '../lib/defaults';
import { readSharePayload } from '../lib/api';
import { sharedView } from '../lib/share';
import { dmy, rm, signCall, when, type CustomerQuote } from '../lib/clientQuotes';

/* The customer's page, in Malay and English. Public: the token after # in the link is the key. */
const T = {
  ms: {
    quote: 'Sebut harga', for: 'Untuk', site: 'Alamat tapak', total: 'Jumlah', monthly: 'Bayaran bulanan', x: (n: number) => `selama ${n} bulan`, full: 'Bayaran penuh', visit: 'Tarikh lawatan', valid: 'Sah sehingga',
    included: 'Termasuk dalam pakej', cond: 'Syarat', sst: 'Harga belum termasuk SST jika berkenaan.', name: 'Nama penuh', sign: 'Tandatangan dalam kotak ini', clear: 'Padam', agree: 'Saya sudah baca dan setuju dengan sebut harga ini.',
    ok: 'Setuju dan tandatangan', no: 'Tidak setuju', why: 'Boleh beritahu sebabnya? (pilihan)', sendNo: 'Hantar jawapan', back: 'Kembali', signed: 'Sudah ditandatangani', by: 'oleh', thanks: 'Terima kasih. Kami akan hubungi anda untuk langkah seterusnya.',
    keep: 'Simpan atau cetak', declined: 'Anda tidak bersetuju dengan sebut harga ini. Kami akan hubungi anda.', expired: 'Sebut harga ini sudah tamat tempoh. Sila minta yang baharu.', cancelled: 'Sebut harga ini sudah dibatalkan. Sila hubungi kami.', saving: 'Menyimpan…', proposal: 'Proposal penuh', jump: 'Terus ke tandatangan',
  },
  en: {
    quote: 'Quotation', for: 'For', site: 'Site address', total: 'Total', monthly: 'Monthly payment', x: (n: number) => `for ${n} months`, full: 'Full payment', visit: 'Visit date', valid: 'Valid until',
    included: 'Included in the package', cond: 'Conditions', sst: 'Price before SST, if applicable.', name: 'Full name', sign: 'Sign in this box', clear: 'Clear', agree: 'I have read and agree to this quotation.',
    ok: 'Agree and sign', no: 'I do not agree', why: 'Would you tell us why? (optional)', sendNo: 'Send answer', back: 'Back', signed: 'Signed', by: 'by', thanks: 'Thank you. We will contact you about the next step.',
    keep: 'Save or print', declined: 'You did not agree to this quotation. We will contact you.', expired: 'This quotation has expired. Please ask us for a new one.', cancelled: 'This quotation was cancelled. Please contact us.', saving: 'Saving…', proposal: 'Full proposal', jump: 'Go to signature',
  },
};
type Lang = keyof typeof T;

/** Package names and server messages are English; shown in Malay on the Malay page. */
const MS: [RegExp, string][] = [
  [/, (\d) years?$/, ', $1 tahun'],
  [/^Extra wall-mounted aircon, (\d) services a year$/, 'Aircond wall-mounted tambahan, $1 servis setahun'],
  [/^Extra cassette aircon, (\d) services a year$/, 'Aircond cassette tambahan, $1 servis setahun'],
  [/^Solar O&M, one visit$/, 'Servis solar O&M, satu lawatan'],
  [/^Aircon chemical service \(4 units\)$/, 'Servis kimia aircond (4 unit)'],
  [/^CCTV preventive service \(4 cameras\)$/, 'Servis pencegahan CCTV (4 kamera)'],
  [/^Please enter your full name\.$/, 'Sila isi nama penuh.'],
  [/^Please tick the box to agree\.$/, 'Sila tanda kotak setuju.'],
  [/^Please sign in the box first\.$/, 'Sila tandatangan dalam kotak dahulu.'],
  [/^This link is not valid\..*$/, 'Pautan ini tidak sah. Sila minta pautan baharu.'],
  [/^This quotation has already been signed\.$/, 'Sebut harga ini sudah ditandatangani.'],
  [/^This quotation is no longer open\..*$/, 'Sebut harga ini sudah ditutup. Sila hubungi kami.'],
  [/^Please open the link again.*$/, 'Sila buka pautan sekali lagi dan semak sebut harga ini.'],
  [/^Could not save just now\..*$/, 'Belum dapat disimpan. Sila cuba sekali lagi.'],
  [/^No connection\..*$/, 'Tiada sambungan internet. Sila cuba sekali lagi.'],
  [/^Not available right now\..*$/, 'Belum tersedia. Sila cuba sebentar lagi.'],
];
const say = (s: string, lang: Lang) => (lang === 'en' ? s : MS.reduce((x, [re, to]) => x.replace(re, to), s));

/** Package scope and conditions, from the 2027 client poster (Rev06). */
function scope(pkg: string, lang: Lang): { items: string[]; cond: string[] } | null {
  const m = /^([SND])([123])$/.exec(pkg);
  if (!m) return null;
  const home = m[1] !== 'S';
  const visits = m[1] === 'D' ? 4 : 2;
  const bonus = Number(m[2]) - 1;
  const ms = lang === 'ms';
  return {
    items: [
      ms ? 'Solar sehingga 20 panel, 2 lawatan pemeriksaan setahun' : 'Solar up to 20 panels, 2 inspection visits a year',
      ms ? 'Pemantauan automatik 24/7 untuk inverter yang serasi dan bersambung' : 'Automatic 24/7 monitoring for compatible, connected inverters',
      ...(home ? [ms ? `Servis normal 4 unit aircond, ${visits} kali setahun` : `Normal service for 4 aircon units, ${visits} times a year`, ms ? '1 pemeriksaan asas CCTV setahun, maksimum 4 kamera' : '1 basic CCTV check a year, up to 4 cameras'] : []),
      ...(bonus ? [ms ? `${bonus} servis aircond percuma, sekali sepanjang tempoh` : `${bonus} free aircon service${bonus > 1 ? 's' : ''}, once during the term`] : []),
    ],
    cond: [
      ms ? 'Satu cucian panel setahun jika prestasi turun lebih 30% akibat kekotoran yang disahkan. Cucian tambahan dicaj berasingan.' : 'One panel wash a year if output drops more than 30% because of confirmed dirt. Extra washes are charged separately.',
      ms ? 'Pemantauan adalah automatik, bukan juruteknik berjaga 24 jam.' : 'Monitoring is automatic, not a technician on duty for 24 hours.',
      ...(home ? [ms ? 'Bahagian, bahan pendingin, chemical wash, akses khas dan pembaikan aircond tidak termasuk.' : 'Aircon parts, refrigerant, chemical wash, special access and repairs are not included.'] : []),
    ],
  };
}

const W = 600;
const H = 200;
const path = (s: number[]) => s.reduce((d, v, i) => d + (i % 2 ? ` ${v}` : `${i ? ' L' : 'M'}${v}`), '');
const Ink = ({ strokes }: { strokes: number[][] }) => (
  <>
    {strokes.map((s, i) => (
      <path key={i} d={path(s)} fill="none" stroke="#0f172a" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
    ))}
  </>
);

function SignaturePad({ strokes, onChange, label }: { strokes: number[][]; onChange: (f: (s: number[][]) => number[][]) => void; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const down = useRef(false);
  const at = (e: PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  };
  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className="w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        down.current = true;
        const p = at(e);
        onChange((s) => [...s, p]);
      }}
      onPointerMove={(e) => {
        if (!down.current) return;
        const [x, y] = at(e);
        onChange((s) => {
          const last = s[s.length - 1];
          if (!last || Math.hypot(x - last[last.length - 2], y - last[last.length - 1]) < 3) return s;
          return [...s.slice(0, -1), [...last, x, y]];
        });
      }}
      onPointerUp={() => (down.current = false)}
      onPointerCancel={() => (down.current = false)}
    >
      <line x1={30} x2={W - 30} y1={160} y2={160} stroke="#cbd5e1" strokeWidth={2} />
      <Ink strokes={strokes} />
    </svg>
  );
}

export default function SignQuote() {
  const [lang, setLang] = useState<Lang>('ms');
  const [token] = useState(() => window.location.hash.replace(/^#/, ''));
  const [q, setQ] = useState<CustomerQuote | null>(null);
  const [error, setError] = useState('');
  const [doc, setDoc] = useState<ReturnType<typeof sharedView> | null>(null);
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [strokes, setStrokes] = useState<number[][]>([]);
  const [no, setNo] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const t = T[lang];

  useEffect(() => {
    signCall(token, { op: 'view' }).then(setQ, (e) => setError(e.message));
  }, [token]);
  useEffect(() => {
    if (q?.snapshot) readSharePayload(q.snapshot).then((p) => p && setDoc(sharedView(p, DEFAULT_SETTINGS)));
  }, [q?.snapshot]);
  useEffect(() => {
    if (q) document.title = `${q.no} ${q.client}`;
  }, [q]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      setQ(await signCall(token, body));
      window.scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const sign = (e: FormEvent) => {
    e.preventDefault();
    void send({ op: 'sign', name, agree, hash: q!.hash, signature: strokes });
  };

  if (!q)
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-center text-slate-600">
        {error ? <p role="alert">{say(error, lang)}</p> : <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />}
      </div>
    );

  const sc = scope(q.pkg, lang);
  const facts: [string, string][] = [
    [t.for, q.client],
    [t.site, q.address],
    ...(q.visitDate ? ([[t.visit, dmy(q.visitDate)]] as [string, string][]) : []),
    ...(q.status === 'open' ? ([[t.valid, dmy(q.validUntil)]] as [string, string][]) : []),
  ];
  return (
    <div className="min-h-full bg-slate-100 py-4 text-slate-800 sm:py-8 print:bg-white print:py-0">
      <main className="mx-auto max-w-2xl space-y-4 px-3 print:max-w-none">
        <div className="no-print flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => setLang(lang === 'ms' ? 'en' : 'ms')}>
            {lang === 'ms' ? 'English' : 'Bahasa Melayu'}
          </button>
        </div>

        {q.status !== 'open' && (
          <section className={`rounded-xl border p-4 ${q.status === 'signed' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white'}`} role="status">
            {q.status === 'signed' ? (
              <>
                <p className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-5 w-5" /> {t.signed} {t.by} {q.signedBy}
                </p>
                <p className="mt-1 text-sm">
                  {when(q.signedAt)}. {t.thanks}
                </p>
                <button type="button" className="btn-secondary no-print mt-3" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> {t.keep}
                </button>
              </>
            ) : (
              <p>{q.status === 'declined' ? t.declined : q.status === 'expired' ? t.expired : t.cancelled}</p>
            )}
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <p className="text-lg font-semibold text-slate-900">{q.company.name}</p>
          <p className="whitespace-pre-line text-sm text-slate-500">{[q.company.address, q.company.phone, q.company.email].filter(Boolean).join('\n')}</p>
          <h1 className="mt-5 text-xl font-semibold text-slate-900">{say(q.title, lang)}</h1>
          <p className="text-sm text-slate-500">
            {t.quote} {q.no} · {dmy(new Date(new Date(q.date).getTime() + 8 * 3600e3).toISOString().slice(0, 10))}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-5 divide-y divide-slate-100 border-y border-slate-200 text-sm">
            {q.items.map((i, n) => (
              <li key={n} className="flex justify-between gap-4 py-2.5">
                <span className="min-w-0 break-words">
                  {say(i.name, lang)}
                  {i.qty !== 1 && ` × ${i.qty}`}
                </span>
                <span className="shrink-0 tabular-nums">{rm(i.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-baseline justify-between gap-4 text-lg font-semibold text-slate-900">
            <span>{t.total}</span>
            <span className="tabular-nums">{rm(q.total)}</span>
          </div>
          {q.kind === 'om' && (
            <p className="mt-1 text-sm">
              {q.pay === 'monthly' ? (
                <>
                  {t.monthly}: <strong>{rm(q.monthly)}</strong> {t.x(q.months)}
                </>
              ) : (
                t.full
              )}
              <span className="block text-slate-500">{t.sst}</span>
            </p>
          )}
          {doc && q.status === 'open' && (
            <button type="button" className="btn-secondary no-print mt-4" onClick={() => document.getElementById('sign-form')?.scrollIntoView({ behavior: 'smooth' })}>
              {t.jump}
            </button>
          )}
          {sc && (
            <>
              <h2 className="mt-5 font-semibold text-slate-900">{t.included}</h2>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{sc.items.map((x) => <li key={x}>{x}</li>)}</ul>
              <h2 className="mt-4 font-semibold text-slate-900">{t.cond}</h2>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-600">{sc.cond.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
          {q.terms && (
            <>
              <h2 className="mt-5 font-semibold text-slate-900">{t.cond}</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{q.terms}</p>
            </>
          )}
          {q.signature && (
            <div className="mt-6 max-w-xs break-inside-avoid">
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full border-b border-slate-400" role="img" aria-label={`${t.signed} ${t.by} ${q.signedBy}`}>
                <Ink strokes={q.signature} />
              </svg>
              <p className="mt-1 text-sm">{q.signedBy}</p>
              <p className="text-xs text-slate-500">{when(q.signedAt)}</p>
            </div>
          )}
        </section>

        {doc && (
          <details className="rounded-xl border border-slate-200 bg-white p-4 print:border-0" open>
            <summary className="cursor-pointer font-semibold text-slate-900 print:hidden">{t.proposal}</summary>
            <div className="mt-3 overflow-x-auto">
              <ProposalDocument project={doc.project} settings={doc.settings} />
            </div>
          </details>
        )}

        {q.status === 'open' &&
          (no ? (
            <section className="no-print space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
              <label className="block text-sm" htmlFor="why">{t.why}</label>
              <textarea id="why" className="input" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              {error && <p className="text-sm text-red-600" role="alert">{say(error, lang)}</p>}
              <div className="flex gap-2">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => send({ op: 'decline', reason })}>{busy ? t.saving : t.sendNo}</button>
                <button type="button" className="btn-secondary" onClick={() => setNo(false)}>{t.back}</button>
              </div>
            </section>
          ) : (
            <form id="sign-form" onSubmit={sign} className="no-print space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="nm">{t.name}</label>
                <input id="nm" className="input !text-base" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium">{t.sign}</span>
                  <button type="button" className="btn-ghost !py-1" onClick={() => setStrokes([])}>{t.clear}</button>
                </div>
                <SignaturePad strokes={strokes} onChange={setStrokes} label={t.sign} />
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-5 w-5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                {t.agree}
              </label>
              {error && <p className="text-sm text-red-600" role="alert">{say(error, lang)}</p>}
              <button className="btn-primary w-full !py-3 !text-base" disabled={busy}>
                {busy && <Loader2 className="h-5 w-5 animate-spin" />} {busy ? t.saving : t.ok}
              </button>
              <button type="button" className="btn-ghost w-full" onClick={() => setNo(true)}>{t.no}</button>
            </form>
          ))}
      </main>
    </div>
  );
}
