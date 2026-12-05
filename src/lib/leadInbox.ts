// Takes in hot leads that the claude.ai Marketing app hands over through its lead Google Sheet
// ("DokterSolar Inbox" tab, read by api/lead-inbox.js). Each lead becomes a project with status
// Lead and a fixed id (mk-…), so taking it in again only updates its notes (e.g. when the TNB
// bill arrives later). Runs for admins, only after this browser has synced with the shared copy,
// so a lead is never created on top of a project someone has already worked on.
import { useEffect, useSyncExternalStore } from 'react';
import { createProject, getProjects, updateProject } from './store';
import { currentMe, useSyncStatus } from './sync';

interface InboxLead {
  row: number;
  key: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  monthlyBill: number;
  billLink: string;
  projectId: string;
  notes: string;
}

export interface InboxState {
  configured: boolean | null;
  lastRun: string | null;
  added: number;
  updated: number;
  error?: string;
}

let state: InboxState = { configured: null, lastRun: null, added: 0, updated: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<InboxState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useLeadInbox = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

let running = false;
let lastAt = 0;
const EVERY_MS = 10 * 60 * 1000;

export async function pullLeadInbox(force = false): Promise<void> {
  if (running || currentMe().role !== 'admin') return;
  if (!force && Date.now() - lastAt < EVERY_MS) return;
  running = true;
  lastAt = Date.now();
  try {
    const res = await fetch('/api/lead-inbox', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) return; // local dev: no server
    const body = (await res.json()) as { configured?: boolean; leads?: InboxLead[]; error?: string };
    if (!res.ok) return set({ error: body.error ?? `Lead inbox failed (${res.status})` });
    if (!body.configured) return set({ configured: false, error: undefined });
    const have = new Map(getProjects().map((p) => [p.id, p]));
    const done: { row: number; key: string }[] = [];
    let added = 0;
    let updated = 0;
    for (const l of body.leads ?? []) {
      const p = have.get(l.projectId);
      if (!p) {
        createProject({
          id: l.projectId,
          customerName: l.name || l.phone || 'Marketing lead',
          email: l.email,
          phone: l.phone,
          address: l.address,
          monthlyBill: l.monthlyBill,
          lat: null,
          lng: null,
          notes: l.notes,
        });
        added++;
      } else {
        // keep everything the team has done; only bring in what Marketing knows that the project doesn't
        const billLine = l.notes.split('\n').find((x) => x.startsWith('TNB bill: https'));
        const patch: Record<string, unknown> = {};
        if (billLine && !p.notes.includes(billLine)) patch.notes = p.notes.replace(/^TNB bill: not received yet.*$/m, '').trimEnd() + '\n' + billLine;
        if (!p.monthlyBill && l.monthlyBill) patch.monthlyBill = l.monthlyBill;
        if (!p.email && l.email) patch.email = l.email;
        if (Object.keys(patch).length) {
          updateProject(p.id, patch);
          updated++;
        }
      }
      done.push({ row: l.row, key: l.key });
    }
    if (done.length) {
      await fetch('/api/lead-inbox', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done }) });
    }
    set({ configured: true, lastRun: new Date().toISOString(), added: state.added + added, updated: state.updated + updated, error: undefined });
  } catch (err) {
    set({ error: (err as Error).message });
  } finally {
    running = false;
  }
}

/** Mount once (in the layout): takes in new leads after the first sync, then every 10 minutes. */
export function useLeadInboxAutoPull() {
  const sync = useSyncStatus();
  const ready = sync.state === 'saved';
  useEffect(() => {
    if (!ready) return;
    void pullLeadInbox();
    const t = setInterval(() => void pullLeadInbox(), EVERY_MS);
    return () => clearInterval(t);
  }, [ready]);
}
