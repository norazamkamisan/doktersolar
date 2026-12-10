import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, normalizeSharePayload, sharedView } from '../src/lib/share.ts';

// Every value that must never reach a share link carries a "SECRET" marker, so the test can
// search the serialised JSON for it whatever key it ends up under.
const settings = {
  companyName: 'Sun Co',
  companyEmail: 'hello@sunco.example',
  companyPhone: '03-1111 2222',
  logo: 'data:image/png;base64,LOGO',
  defaultPanelWattage: 610,
  defaultPanelWidth: 1.13,
  defaultPanelLength: 2.38,
  firstYearDegradation: 1,
  degradation: 0.4,
  panelWarrantyYears: 30,
  performanceWarrantyYears: 30,
  inverter: 'Solis',
  inverterWarrantyYears: 10,
  batteryBrand: 'BYD',
  batteryModel: 'HVS',
  batteryPricePerKwh: 1800,
  batteryWarrantyYears: 10,
  pricePerWatt: 3.1,
  tariff: 0.5,
  currency: 'RM',
  peakSunHours: 3.6,
  userName: 'Default Designer',
  userPhone: '012-000 0000',
  userEmail: 'designer@sunco.example',
  companyAddress: '1 Jalan Suria\nShah Alam',
  companyWebsite: 'sunco.example',
  coverImage: 'data:image/jpeg;base64,COVER',
  coverLetter: 'Thank you for your interest.',
  aboutUs: 'We install solar.',
  panelBrand: 'Jinko',
  panelModel: 'Tiger Neo',
  depositPct: 30,
  quoteNote: 'Prices include SST.',
  paymentDetails: 'Maybank 5140-0000-0000 Sun Co Sdn Bhd',
  terms: 'Terms for {customer}.',
  caseStudies: [{ title: 'Factory', text: '1 MWp', image: 'data:image/jpeg;base64,CASESTUDY' }],
  salespeople: [
    { id: 'sp-1', name: 'Aina Rahman', phone: '012-345 6789', email: 'aina@sunco.example' },
    { id: 'sp-2', name: 'SECRET-colleague', phone: 'SECRET-colleague-phone', email: 'SECRET-colleague@sunco.example' },
  ],
  fixedCharge: 10,
  afaSen: 3.6,
  priceList: [
    { id: 'pl-1', category: 'Panels', item: 'SECRET-panel-item', uom: 'pc', price: 123.45, supplier: 'SECRET-supplier', note: 'SECRET-pl-note', updated: '2026-11-01' },
  ],
  sstPct: 8,
  markupPct: 25,
  contingencyPct: 5,
  costCategories: ['SECRET-cost-category'],
  costUnits: ['SECRET-unit'],
  cashCategories: ['SECRET-cash-category'],
  payMethods: ['SECRET-pay-method'],
};

const project = {
  id: 'p-1',
  customerName: 'Lim Ah Kow',
  email: 'SECRET-customer@example.com',
  phone: 'SECRET-customer-phone',
  address: '12 Jalan Mawar, Petaling Jaya',
  lat: 3.1234567891,
  lng: 101.6543210987,
  monthlyBill: 450,
  status: 'Proposal Sent',
  notes: 'SECRET-notes',
  updatedBy: 'SECRET-updated-by',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-11-20T00:00:00.000Z',
  design: {
    roof: [[3.12345678912, 101.65432109876], [3.1235, 101.6544], [3.1236, 101.6542]],
    extraRoofs: [{ roof: [[3.1, 101.6], [3.2, 101.7], [3.3, 101.8]], tilt: 15, azimuth: 90 }],
    panelWattage: 610,
    panelWidth: 1.13,
    panelHeight: 2.38,
    orientation: 'portrait',
    tilt: 20,
    azimuth: 180,
    setback: 0.5,
    gap: 0.02,
    maxPanels: 0,
  },
  energy: {
    peakSunHours: 3.6,
    tariff: 0.5,
    tariffModel: 'tnb',
    touPeakPct: 40,
    maxDemandKw: 50,
    exportRate: 0.2,
    daytimeUsePct: 30,
    pricePerWatt: 3.1,
    firstYearDegradation: 1,
    degradation: 0.4,
    escalation: 2,
    usePvWatts: true,
    pvwatts: { annual: 10000, monthly: Array(12).fill(833), fetchedAt: '2026-11-01T00:00:00.000Z' },
  },
  panelCount: 16,
  systemKw: 9.76,
  importedKw: 9.5,
  monthlyKwh: 900,
  bill: {
    fileName: 'SECRET-bill.pdf',
    customerName: 'SECRET-bill-name',
    postalAddress: 'SECRET-postal-address',
    premiseAddress: 'SECRET-premise-address',
    accountNo: 'SECRET-220012345678',
    invoiceNo: 'SECRET-invoice',
    billDate: '2026-10-31',
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    periodDays: 31,
    dueDate: '2026-11-21',
    readingType: 'SECRET-reading-type',
    tariff: 'Tarif Kediaman',
    category: 'residential',
    deposit: 98765.43,
    totalDue: 87654.32,
    previousBalance: 76543.21,
    currentCharge: 65432.1,
    usageKwh: 57775,
    charges: {
      energyRate: 0.2703, energyRm: 11111.11, afaRm: 22222.22, capacityRate: 0.0455, capacityRm: 33333.33,
      networkRate: 0.1285, networkRm: 44444.44, retailRm: 55555.55, rebatesRm: -66666.66, maxDemandRm: 77777.77,
      usageChargeRm: 88888.88, serviceTaxRm: 99999.99, kwtbbRm: 12121.21, lateSurchargeRm: 13131.31,
    },
    history: [{ month: 'SECRET-history-month', rm: 14141.41, kwh: 15151 }],
    averageKwh: 16161,
    meterNo: 'SECRET-meter-no',
    importKwh: 17171,
    exportKwh: 18181,
    maxDemandKw: 42,
    kvarh: 19191,
    declaredLoadKw: 20202,
    powerFactor: 0.8765,
    nem: { certificateNo: 'SECRET-nem-cert', balanceKwh: 21212 },
    warnings: ['SECRET-warning'],
    scannedAt: '2026-11-01T00:00:00.000Z',
    targetOffsetPct: 80,
  },
  proposalSentAt: '2026-11-21T00:00:00.000Z',
  quote: { inverterModel: 'Solis 8K', inverterKw: 8, inverterQty: 1, systemPrice: 30000, discount: 1000 },
  salespersonId: 'sp-1',
  costing: {
    items: [{ id: 'c-1', description: 'SECRET-cost-item', category: 'SECRET-cost-cat', unit: 'pc', qty: 1, rate: 23232.32, markupPct: 10, remarks: 'SECRET-cost-remarks' }],
    markupPct: 25, contingencyPct: 5, sstPct: 8, priceFrom: 'proposal',
    scenarios: [{ name: 'SECRET-scenario', markupPct: 20 }],
    targetMarginPct: 15,
  },
  cashflow: {
    payments: [{ id: 'pay-1', due: '2026-12-01', payee: 'SECRET-payee', category: 'x', description: 'SECRET-pay-desc', ref: 'SECRET-ref', amount: 24242.42, status: 'Not Paid', paid: 0, priority: 'High', remarks: 'SECRET-pay-remarks' }],
    cashIn: [{ id: 'in-1', date: '2026-12-01', ref: 'SECRET-cashin-ref', received: 25252.52, outstanding: 0, status: 'Paid', remarks: 'SECRET-cashin' }],
    cashOut: [{ id: 'out-1', date: '2026-12-01', payee: 'SECRET-cashout-payee', category: 'x', description: 'x', amount: 26262.62, status: 'Paid', method: 'SECRET-method', remarks: 'SECRET-cashout' }],
  },
  siteVisit: { answers: { roofType: 'SECRET-site-visit' }, notes: 'SECRET-site-notes', visitedAt: '2026-11-02' },
  battery: { kwh: 10, kw: 5, usablePct: 90, efficiencyPct: 90, pricePerKwh: 1800, price: 18000, brand: 'BYD', model: 'HVS 10.2', backupLoadKw: 2 },
};

const FORBIDDEN_KEYS = [
  'costing', 'cashflow', 'siteVisit', 'salespersonId', 'notes', 'updatedBy', 'salespeople', 'priceList',
  'accountNo', 'invoiceNo', 'meterNo', 'charges', 'history', 'nem', 'postalAddress', 'premiseAddress',
  'importKwh', 'exportKwh', 'kvarh', 'powerFactor', 'deposit', 'totalDue', 'currentCharge', 'usageKwh',
  'logo', 'coverImage', 'costCategories', 'payMethods', 'markupPct', 'sstPct',
];

// numbers that only exist in forbidden places (costs, bill charges and readings)
const FORBIDDEN_NUMBERS = [
  98765.43, 87654.32, 76543.21, 65432.1, 57775, 11111.11, 22222.22, 33333.33, 44444.44, 55555.55, 66666.66,
  77777.77, 88888.88, 99999.99, 12121.21, 13131.31, 14141.41, 15151, 16161, 17171, 18181, 19191, 20202, 21212,
  23232.32, 24242.42, 25252.52, 26262.62, 123.45,
];

function keysOf(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) (out.add(k), keysOf(v, out));
  return out;
}

function assertClean(payload) {
  const json = JSON.stringify(payload);
  assert.ok(!json.includes('SECRET'), `share payload leaks: ${json.match(/.{0,40}SECRET.{0,40}/)?.[0]}`);
  assert.ok(!json.includes('data:image'), 'share payload carries images');
  const keys = keysOf(payload);
  for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `share payload has forbidden key "${k}"`);
  for (const n of FORBIDDEN_NUMBERS) assert.ok(!json.includes(String(n)), `share payload has forbidden value ${n}`);
}

test('the share payload carries no internal data', () => {
  assertClean(buildPayload(project, settings));
});

test('the share payload carries what the proposal shows', () => {
  const { p, s, by } = buildPayload(project, settings);
  assert.equal(p.customerName, 'Lim Ah Kow');
  assert.equal(p.address, '12 Jalan Mawar, Petaling Jaya');
  assert.deepEqual(p.design.roof[0], [3.1234568, 101.6543211]);
  assert.equal(p.design.extraRoofs.length, 1);
  assert.equal(p.energy.tariffModel, 'tnb');
  assert.equal(p.energy.pvwatts.annual, 10000);
  assert.deepEqual(p.bill, { category: 'residential', tariff: 'Tarif Kediaman', maxDemandKw: 42, targetOffsetPct: 80 });
  assert.deepEqual(p.quote, project.quote);
  assert.deepEqual(p.battery, project.battery);
  assert.equal(s.companyEmail, 'hello@sunco.example');
  assert.equal(s.paymentDetails, settings.paymentDetails);
  assert.deepEqual(s.caseStudies, [{ title: 'Factory', text: '1 MWp', image: null }]);
  // only the salesperson who prepared it, not the team
  assert.deepEqual(by, { name: 'Aina Rahman', phone: '012-345 6789', email: 'aina@sunco.example' });
});

test('without a salesperson, the preparer is the name in Settings', () => {
  const { by } = buildPayload({ ...project, salespersonId: undefined }, settings);
  assert.deepEqual(by, { name: 'Default Designer', phone: '012-000 0000', email: 'designer@sunco.example' });
});

test('an old full payload still opens, cut down to the allow-list', () => {
  // links made before the allow-list: the whole project (notes blanked) and settings without images
  const { logo, coverImage, ...oldSettings } = settings;
  const old = { p: { ...project, notes: '' }, s: oldSettings };
  const payload = normalizeSharePayload(JSON.parse(JSON.stringify(old)));
  assert.ok(payload);
  assertClean(payload);
  assert.equal(payload.p.customerName, 'Lim Ah Kow');
  assert.equal(payload.by.name, 'Aina Rahman');
  assert.equal(payload.s.paymentDetails, settings.paymentDetails);
});

test('a new payload reads back unchanged', () => {
  const built = buildPayload(project, settings);
  assert.deepEqual(normalizeSharePayload(JSON.parse(JSON.stringify(built))), built);
});

test('rubbish is not a payload', () => {
  assert.equal(normalizeSharePayload(null), null);
  assert.equal(normalizeSharePayload('x'), null);
  assert.equal(normalizeSharePayload({ s: {} }), null);
});

test('the proposal page renders the preparer from the payload', () => {
  const defaults = { ...settings, userName: 'X', salespeople: [], priceList: [] };
  const { project: p, settings: s } = sharedView(buildPayload(project, settings), defaults);
  assert.equal(p.customerName, 'Lim Ah Kow');
  assert.equal(p.salespersonId, undefined);
  assert.equal(s.userName, 'Aina Rahman');
  assert.equal(s.userEmail, 'aina@sunco.example');
  assert.deepEqual(s.salespeople, []);
  assert.equal(s.logo, null);
});
