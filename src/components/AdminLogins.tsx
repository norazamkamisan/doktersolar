import { useEffect, useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { useMe, useSyncStatus } from '../lib/sync';

interface AdminLogin {
  id: string;
  loginId: string;
  name: string;
  role: 'admin' | 'sales';
}

const MIN_PASSWORD = 10;

async function call(init: RequestInit, query = ''): Promise<AdminLogin[]> {
  const r = await fetch(`/api/users${query}`, { ...init, headers: { 'Content-Type': 'application/json' }, cache: 'no-store' });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status}).`);
  return body.users ?? [];
}

/** One named admin: name, login ID, new password, remove. `login` undefined = adding a new one. */
function AdminRow({ login, isMe, onDone, onCancel }: { login?: AdminLogin; isMe: boolean; onDone: (users: AdminLogin[]) => void; onCancel?: () => void }) {
  const [name, setName] = useState(login?.name ?? '');
  const [loginId, setLoginId] = useState(login?.loginId ?? '');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = login?.id ?? 'new';

  const run = async (fn: () => Promise<AdminLogin[]>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      onDone(await fn());
      setPassword('');
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  };
  const save = () =>
    run(
      () => call({ method: 'POST', body: JSON.stringify({ id: login?.id, role: 'admin', name: name.trim(), loginId: loginId.trim(), password: password || undefined }) }),
      login ? (password ? 'Saved. They sign in with the new password (other devices are signed out).' : 'Saved.') : 'Admin login created.',
    );

  return (
    <div className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_1fr_auto_auto]">
      <div>
        <label className="label" htmlFor={`adm-name-${key}`}>
          Name
        </label>
        <input id={`adm-name-${key}`} className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor={`adm-login-${key}`}>
          Login ID
        </label>
        <input id={`adm-login-${key}`} className="input" value={loginId} autoCapitalize="none" spellCheck={false} placeholder="e.g. nora" onChange={(e) => setLoginId(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor={`adm-pass-${key}`}>
          {login ? 'New password (optional)' : 'Password'}
        </label>
        <input
          id={`adm-pass-${key}`}
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          placeholder={`at least ${MIN_PASSWORD} characters`}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button type="button" className="btn-primary" onClick={save} disabled={busy || !name.trim() || !loginId.trim() || (!login && password.length < MIN_PASSWORD)}>
        {login ? 'Save' : 'Create admin'}
      </button>
      {login ? (
        <button
          type="button"
          className="btn-ghost text-red-600"
          disabled={busy || isMe}
          title={isMe ? "You can't remove your own login" : undefined}
          onClick={() => {
            if (!confirm(`Remove ${login.name || login.loginId}'s admin login? They are signed out everywhere.`)) return;
            void run(() => call({ method: 'DELETE' }, `?id=${encodeURIComponent(login.id)}`), 'Removed.');
          }}
        >
          Remove
        </button>
      ) : (
        <button type="button" className="btn-ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      )}
      {msg && <p className={`text-xs sm:col-span-5 ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
    </div>
  );
}

/**
 * Settings → Admin logins: each admin signs in with their own login ID, so changes record who made
 * them. Once one exists, the shared "admin + site password" login stops working.
 */
export default function AdminLogins() {
  const sync = useSyncStatus();
  const me = useMe();
  const enabled = sync.state !== 'local';
  const [users, setUsers] = useState<AdminLogin[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    call({ method: 'GET' })
      .then((u) => alive && setUsers(u))
      .catch((err) => alive && setError((err as Error).message));
    return () => {
      alive = false;
    };
  }, [enabled]);

  const admins = (users ?? []).filter((u) => u.role === 'admin');
  const done = (u: AdminLogin[]) => {
    setUsers(u);
    setAdding(false);
  };

  return (
    <div className="mt-6 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-1.5 font-medium text-slate-900">
            <ShieldCheck className="h-4 w-4 text-slate-500" /> Admin logins
          </h3>
          <p className="text-sm text-slate-500">
            Each admin signs in with their own login ID and password, so every change records who made it.
            {admins.length === 0
              ? ' Once you add the first one, the shared site-password login stops working: you are signed out and sign in again with your new login.'
              : ' The shared site-password login is switched off.'}
          </p>
        </div>
        {enabled && users && !adding && (
          <button type="button" className="btn-secondary shrink-0" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add admin
          </button>
        )}
      </div>
      {!enabled && <p className="text-xs text-amber-700">Logins need Google Drive storage, which isn't set up here.</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {admins.map((a) => (
        <AdminRow key={a.id} login={a} isMe={a.id === me.adminId} onDone={done} />
      ))}
      {adding && <AdminRow isMe={false} onDone={done} onCancel={() => setAdding(false)} />}
    </div>
  );
}
