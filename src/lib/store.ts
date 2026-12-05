import { useSyncExternalStore } from 'react';
import type { DesignSettings, EnergySettings, Project, Settings } from '../types';
import { DEFAULT_SETTINGS, defaultDesign, defaultEnergy, normalizeProject, withComputed } from './defaults';
import { buildSeedProjects } from './seed';
import { noteProjectChanges, noteSettingsChange, startSync } from './sync';
import { setAfaSen } from './solar';

export { DEFAULT_SETTINGS };

const PROJECTS_KEY = 'doktersolar.projects.v1';
const SETTINGS_KEY = 'doktersolar.settings.v1';

/* ------------------------------------------------------------------ */
/* tiny external store over localStorage                               */
/* ------------------------------------------------------------------ */

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('DokterSolar: could not save to localStorage', err);
    alert('Could not save — browser storage may be full (try a smaller logo).');
  }
}

let settings: Settings = { ...DEFAULT_SETTINGS, ...(read<Partial<Settings>>(SETTINGS_KEY) ?? {}) };
setAfaSen(settings.afaSen);
const normalize = (list: Project[]) => list.map(normalizeProject);
let projects: Project[] = normalize(read<Project[]>(PROJECTS_KEY) ?? buildSeedProjects(settings));
if (!localStorage.getItem(PROJECTS_KEY)) write(PROJECTS_KEY, projects);

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// keep multiple tabs in sync
window.addEventListener('storage', (e) => {
  if (e.key === PROJECTS_KEY) projects = normalize(read<Project[]>(PROJECTS_KEY) ?? []);
  if (e.key === SETTINGS_KEY) {
    settings = { ...DEFAULT_SETTINGS, ...(read<Partial<Settings>>(SETTINGS_KEY) ?? {}) };
    setAfaSen(settings.afaSen);
  }
  emit();
});

/** Record which projects changed or were removed, for syncing to the shared copy. */
function noteDiff(prev: Project[], next: Project[]) {
  const before = new Map(prev.map((p) => [p.id, p]));
  const changed: string[] = [];
  for (const p of next) {
    if (before.get(p.id) !== p) changed.push(p.id);
    before.delete(p.id);
  }
  noteProjectChanges(changed, [...before.keys()]);
}

function commitProjects(next: Project[]) {
  const prev = projects;
  projects = next;
  write(PROJECTS_KEY, projects);
  noteDiff(prev, next);
  emit();
}

export function useProjects(): Project[] {
  return useSyncExternalStore(subscribe, () => projects);
}

export function useProject(id: string | undefined): Project | undefined {
  return useSyncExternalStore(subscribe, () => projects.find((p) => p.id === id));
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, () => settings);
}

export function getSettings(): Settings {
  return settings;
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export type NewProjectInput = Pick<Project, 'customerName' | 'email' | 'phone' | 'address' | 'monthlyBill'> & {
  lat: number | null;
  lng: number | null;
} & Partial<Pick<Project, 'id' | 'notes' | 'monthlyKwh' | 'importedKw' | 'bill' | 'salespersonId'>> & {
    /** overrides for the default energy settings (e.g. the tariff from a scanned bill) */
    energy?: Partial<EnergySettings>;
  };

export function createProject({ energy, ...input }: NewProjectInput): Project {
  const now = new Date().toISOString();
  const p: Project = withComputed({
    id: newId(),
    status: 'Lead',
    notes: '',
    ...input,
    createdAt: now,
    updatedAt: now,
    design: defaultDesign(settings),
    energy: { ...defaultEnergy(settings), ...energy },
    panelCount: 0,
    systemKw: 0,
    proposalSentAt: null,
  });
  commitProjects([p, ...projects]);
  return p;
}

export function updateProject(id: string, patch: Partial<Project> | ((p: Project) => Partial<Project>)): void {
  commitProjects(
    projects.map((p) => {
      if (p.id !== id) return p;
      const changes = typeof patch === 'function' ? patch(p) : patch;
      let next: Project = { ...p, ...changes, updatedAt: new Date().toISOString() };
      if (changes.design) next = withComputed(next);
      if (changes.status === 'Proposal Sent' && !next.proposalSentAt) next.proposalSentAt = next.updatedAt;
      return next;
    }),
  );
}

export function updateDesign(id: string, patch: Partial<DesignSettings>): void {
  updateProject(id, (p) => ({ design: { ...p.design, ...patch } }));
}

export function updateEnergy(id: string, patch: Partial<EnergySettings>): void {
  updateProject(id, (p) => ({ energy: { ...p.energy, ...patch } }));
}

export function deleteProject(id: string): void {
  commitProjects(projects.filter((p) => p.id !== id));
}

export function updateSettings(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  setAfaSen(settings.afaSen);
  write(SETTINGS_KEY, settings);
  noteSettingsChange();
  emit();
}

/**
 * Add or replace projects in bulk (e.g. an OpenSolar import). Projects with the same id are
 * replaced, so importing the same file twice doesn't create duplicates. Saved all-or-nothing:
 * if browser storage is full, nothing changes and an error is thrown.
 */
export function importProjects(incoming: Project[], options: { removeDemo?: boolean } = {}): { added: number; updated: number } {
  const incomingIds = new Set(incoming.map((p) => p.id));
  const kept = projects.filter((p) => !incomingIds.has(p.id) && !(options.removeDemo && p.id.startsWith('demo-')));
  const updated = projects.filter((p) => incomingIds.has(p.id)).length;
  const next = [...normalize(incoming), ...kept].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  try {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
  } catch {
    throw new Error('Not enough browser storage for this import. Remove some projects or the company logo and try again.');
  }
  const prev = projects;
  projects = next;
  noteDiff(prev, next);
  emit();
  return { added: incoming.length - updated, updated };
}

/** Remove every project whose id starts with `prefix` (e.g. undo an import). */
export function removeProjectsWithPrefix(prefix: string): number {
  const before = projects.length;
  commitProjects(projects.filter((p) => !p.id.startsWith(prefix)));
  return before - projects.length;
}

export function resetDemoData(): void {
  settings = { ...DEFAULT_SETTINGS };
  setAfaSen(settings.afaSen);
  write(SETTINGS_KEY, settings);
  noteSettingsChange();
  commitProjects(buildSeedProjects(settings));
}

// Keep in step with the shared copy in Google Drive, where the site has it set up (see lib/sync.ts).
startSync({
  getProjects: () => projects,
  getSettings: () => settings,
  apply(nextProjects, nextSettings) {
    projects = normalize(nextProjects);
    write(PROJECTS_KEY, projects);
    if (nextSettings) {
      settings = { ...DEFAULT_SETTINGS, ...nextSettings };
      setAfaSen(settings.afaSen);
      write(SETTINGS_KEY, settings);
    }
    emit();
  },
});

/** Current projects, outside React (e.g. for background imports). */
export function getProjects(): Project[] {
  return projects;
}
