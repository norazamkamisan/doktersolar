import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupHours, monthFlow, suggestBatteryKwh, usableKwh } from '../src/lib/battery.ts';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `expected ${b}, got ${a}`);
const B = { kwh: 10, usablePct: 90, efficiencyPct: 90 };

test('without a battery, spare solar is exported and the evening comes from the grid', () => {
  // 30 days: 600 kWh solar, 900 kWh use, 30% of use in daylight (270 kWh)
  const f = monthFlow(600, 900, 30, 30, null);
  near(f.direct, 270);
  near(f.exported, 330);
  near(f.imported, 630);
  near(f.stored, 0);
});

test('a battery stores spare solar (up to its usable size each day) for the evening', () => {
  const f = monthFlow(600, 900, 30, 30, B);
  // 11 kWh spare a day, battery takes 9 usable kWh a day → 270 stored, 243 back after losses
  near(f.stored, 270);
  near(f.discharged, 243);
  near(f.exported, 60);
  near(f.imported, 630 - 243);
  // energy balance: solar = direct + stored + exported; use = direct + discharged + imported
  near(f.direct + f.stored + f.exported, 600);
  near(f.direct + f.discharged + f.imported, 900);
});

test("the battery never gives back more than the evening needs", () => {
  // little evening use: 100 kWh use, 90% in daylight → 10 kWh in the evening
  const f = monthFlow(600, 100, 30, 90, B);
  near(f.discharged, 10);
  near(f.stored, 10 / 0.9);
});

test('no solar or no spare solar leaves the battery idle', () => {
  near(monthFlow(0, 900, 30, 30, B).discharged, 0);
  near(monthFlow(200, 900, 30, 30, B).discharged, 0); // all 200 used in daylight
});

test('usable size, backup hours and suggested size', () => {
  near(usableKwh(B), 9);
  near(backupHours(B, 1.5), 6);
  assert.equal(backupHours(B, 0), 0);
  // daily: solar 20, use 30 at 30% daylight → 9 direct, 11 spare, 21 evening → 11/0.9 = 12.2 → 10 kWh
  assert.equal(suggestBatteryKwh(20 * 365, 30 * 365, 30), 10);
  assert.equal(suggestBatteryKwh(0, 1000, 30), 0);
  assert.equal(suggestBatteryKwh(2 * 365, 30 * 365, 30), 5); // at least 5 kWh
});
