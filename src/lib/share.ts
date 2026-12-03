/**
 * What a proposal share link carries.
 *
 * Anyone holding a share link can decode it (the data sits in the URL fragment), so the payload is
 * an explicit allow-list of what the customer proposal page (/proposals/:id) renders, and nothing
 * else. Internal data (costing, cashflow, site visit, notes, the sales team, the supplier price
 * list, the TNB account number, meter readings and bill charge lines) is never included.
 *
 * Pure functions with type-only imports, so they can be tested with Node (tests/share.test.mjs).
 */
import type {
  CaseStudy,
  DesignSettings,
  EnergySettings,
  LatLng,
  Project,
  ProjectBattery,
  ProjectBill,
  ProjectQuote,
  RoofFace,
  Settings,
} from '../types';

/** The scanned-bill fields the proposal uses: tariff label, category, sizing target and max demand. */
export type SharedBill = Partial<Pick<ProjectBill, 'category' | 'tariff' | 'maxDemandKw' | 'targetOffsetPct'>>;

export type SharedProject = Pick<
  Project,
  'id' | 'customerName' | 'address' | 'lat' | 'lng' | 'monthlyBill' | 'updatedAt' | 'proposalSentAt' | 'design' | 'energy' | 'panelCount' | 'systemKw'
> &
  Partial<Pick<Project, 'monthlyKwh' | 'quote' | 'battery'>> & { bill?: SharedBill };

/** Company details, proposal wording and product lines shown on the proposal (no images). */
export const SHARED_SETTINGS_KEYS = [
  'companyName',
  'companyEmail',
  'companyPhone',
  'companyAddress',
  'companyWebsite',
  'coverLetter',
  'aboutUs',
  'panelBrand',
  'panelModel',
  'panelWarrantyYears',
  'performanceWarrantyYears',
  'inverter',
  'inverterWarrantyYears',
  'batteryBrand',
  'batteryModel',
  'batteryWarrantyYears',
  'currency',
  'fixedCharge',
  'depositPct',
  'quoteNote',
  'paymentDetails',
  'terms',
] as const satisfies readonly (keyof Settings)[];

export type SharedSettings = Partial<Pick<Settings, (typeof SHARED_SETTINGS_KEYS)[number]>> & {
  /** case studies without their pictures */
  caseStudies?: CaseStudy[];
};

/** The salesperson who prepared the proposal ("Prepared by" and the page footer). */
export interface SharedPreparer {
  name: string;
  phone: string;
  email: string;
}

export interface SharePayload {
  /** 2 = allow-listed payload; older links carried the whole project and settings */
  v: 2;
  p: SharedProject;
  s: SharedSettings;
  by: SharedPreparer;
}

const PROJECT_KEYS = [
  'id',
  'customerName',
  'address',
  'lat',
  'lng',
  'monthlyBill',
  'monthlyKwh',
  'updatedAt',
  'proposalSentAt',
  'panelCount',
  'systemKw',
] as const satisfies readonly (keyof Project)[];

const DESIGN_KEYS = [
  'panelWattage',
  'panelWidth',
  'panelHeight',
  'orientation',
  'tilt',
  'azimuth',
  'setback',
  'gap',
  'maxPanels',
] as const satisfies readonly (keyof DesignSettings)[];

const ENERGY_KEYS = [
  'peakSunHours',
  'tariff',
  'tariffModel',
  'touPeakPct',
  'maxDemandKw',
  'exportRate',
  'daytimeUsePct',
  'pricePerWatt',
  'firstYearDegradation',
  'degradation',
  'escalation',
  'usePvWatts',
  'pvwatts',
] as const satisfies readonly (keyof EnergySettings)[];

const QUOTE_KEYS = ['inverterModel', 'inverterKw', 'inverterQty', 'systemPrice', 'discount'] as const satisfies readonly (keyof ProjectQuote)[];

const BATTERY_KEYS = [
  'kwh',
  'kw',
  'usablePct',
  'efficiencyPct',
  'pricePerKwh',
  'price',
  'brand',
  'model',
  'backupLoadKw',
] as const satisfies readonly (keyof ProjectBattery)[];

const BILL_KEYS = ['category', 'tariff', 'maxDemandKw', 'targetOffsetPct'] as const satisfies readonly (keyof ProjectBill)[];

/** Copy only `keys` that are set (old links may lack newer fields). */
function pick<T extends object, K extends keyof T>(obj: T | null | undefined, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  if (!obj || typeof obj !== 'object') return out;
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

const round = (ring: LatLng[] | undefined): LatLng[] =>
  (Array.isArray(ring) ? ring : []).map(([a, b]) => [+(+a).toFixed(7), +(+b).toFixed(7)] as LatLng);

function sharedDesign(d: DesignSettings): DesignSettings {
  const design = { ...pick(d, DESIGN_KEYS), roof: round(d?.roof) } as DesignSettings;
  if (Array.isArray(d?.extraRoofs)) {
    design.extraRoofs = d.extraRoofs.map((f: RoofFace) => ({ roof: round(f.roof), tilt: f.tilt, azimuth: f.azimuth }));
  }
  return design;
}

function sharedProject(p: Project): SharedProject {
  const out = { ...pick(p, PROJECT_KEYS), design: sharedDesign(p.design), energy: pick(p.energy, ENERGY_KEYS) } as SharedProject;
  if (p.quote) out.quote = pick(p.quote, QUOTE_KEYS);
  if (p.battery) out.battery = pick(p.battery, BATTERY_KEYS);
  if (p.bill) out.bill = pick(p.bill, BILL_KEYS);
  return out;
}

function sharedSettings(s: Settings): SharedSettings {
  const out: SharedSettings = pick(s, SHARED_SETTINGS_KEYS);
  if (Array.isArray(s?.caseStudies)) out.caseStudies = s.caseStudies.map((c) => ({ title: c.title, text: c.text, image: null }));
  return out;
}

/** The project's salesperson, else the name, phone and email in Settings (as lib/proposal.ts preparedBy). */
function preparerOf(p: Pick<Project, 'salespersonId'>, s: Pick<Settings, 'salespeople' | 'userName' | 'userPhone' | 'userEmail'>): SharedPreparer {
  const sp = p?.salespersonId ? (s?.salespeople ?? []).find((x) => x.id === p.salespersonId) : undefined;
  const src = sp ?? { name: s?.userName, phone: s?.userPhone, email: s?.userEmail };
  return { name: src.name ?? '', phone: src.phone ?? '', email: src.email ?? '' };
}

/** The share-link payload for a proposal: only what the customer proposal page shows. */
export function buildPayload(p: Project, s: Settings): SharePayload {
  return { v: 2, p: sharedProject(p), s: sharedSettings(s), by: preparerOf(p, s) };
}

/**
 * A decoded share link, cut down to the allow-list. Links made before the allow-list carried the
 * whole project and settings: they still open, and the extra data is dropped on reading.
 */
export function normalizeSharePayload(raw: unknown): SharePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { p?: Project; s?: Settings; by?: Partial<SharedPreparer> };
  if (!r.p || typeof r.p !== 'object' || !r.p.design || !r.p.energy) return null;
  const s = (r.s ?? {}) as Settings;
  const payload = buildPayload(r.p, s);
  if (r.by && typeof r.by === 'object') {
    payload.by = { name: `${r.by.name ?? ''}`, phone: `${r.by.phone ?? ''}`, email: `${r.by.email ?? ''}` };
  }
  return payload;
}

/**
 * The project and settings the proposal page renders from a share link. Fields the link doesn't
 * carry get neutral values; the preparer comes from `by` (Settings' userName / userPhone / userEmail
 * are the "Prepared by" fallback in lib/proposal.ts preparedBy, and no sales team is carried).
 */
export function sharedView(payload: SharePayload, defaults: Settings): { project: Project; settings: Settings } {
  const p = payload.p;
  const project: Project = {
    email: '',
    phone: '',
    notes: '',
    status: 'Proposal Sent',
    createdAt: p.updatedAt,
    ...p,
    bill: p.bill as ProjectBill | undefined,
  };
  const settings: Settings = {
    ...defaults,
    ...payload.s,
    caseStudies: payload.s.caseStudies ?? [],
    logo: null,
    coverImage: null,
    salespeople: [],
    priceList: [],
    userName: payload.by.name,
    userPhone: payload.by.phone,
    userEmail: payload.by.email,
  };
  return { project, settings };
}
