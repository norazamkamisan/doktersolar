/**
 * Battery (BESS) maths for one month. Self-contained (no imports) so the tests can load it with Node.
 *
 * Each day, solar first covers the use while the sun is up (a share of the day's use). Solar left
 * over charges the battery (up to its usable size, one cycle a day) and the rest is exported. In
 * the evening the battery covers use before the grid does; a round trip through the battery loses
 * a little energy.
 *
 * Under full net metering every exported kWh already offsets a bought one, so storing it gains
 * nothing on the bill (it would only lose the round-trip losses): the battery is then left out of
 * the bill maths and counts for backup only.
 */

export interface BatterySpec {
  /** nameplate capacity, kWh */
  kwh: number;
  /** usable share of the capacity, % */
  usablePct: number;
  /** round-trip efficiency, % */
  efficiencyPct: number;
}

export interface MonthFlow {
  /** solar used straight away, kWh */
  direct: number;
  /** solar stored in the battery, kWh */
  stored: number;
  /** battery energy used, kWh */
  discharged: number;
  /** solar sent to the grid, kWh */
  exported: number;
  /** bought from the grid, kWh (before any net-metering credit) */
  imported: number;
}

export const usableKwh = (b: BatterySpec) => Math.max(0, b.kwh) * Math.min(100, Math.max(0, b.usablePct)) / 100;

/**
 * One month's energy flows.
 * @param solar solar generated in the month, kWh
 * @param usage electricity used in the month, kWh
 * @param days days in the month
 * @param daytimePct share of use while the sun is up, %
 * @param battery the battery, or null
 */
export function monthFlow(solar: number, usage: number, days: number, daytimePct: number, battery: BatterySpec | null): MonthFlow {
  const g = Math.max(0, solar);
  const u = Math.max(0, usage);
  const dayUse = (u * Math.min(100, Math.max(0, daytimePct))) / 100;
  const direct = Math.min(g, dayUse);
  const excess = g - direct;
  const evening = u - direct; // night use, plus any daytime use solar didn't cover
  let stored = 0;
  let discharged = 0;
  if (battery && days > 0) {
    const eff = Math.min(100, Math.max(1, battery.efficiencyPct)) / 100;
    const perDay = Math.min(excess / days, usableKwh(battery));
    discharged = Math.min(perDay * days * eff, evening);
    stored = discharged / eff;
  }
  return { direct, stored, discharged, exported: excess - stored, imported: evening - discharged };
}

/** How long the usable battery runs essential loads during a power cut, hours. */
export const backupHours = (b: BatterySpec, loadKw: number) => (loadKw > 0 ? usableKwh(b) / loadKw : 0);

/**
 * A battery size that stores the day's spare solar for the evening: the smaller of the average
 * daily excess solar and the evening use, in 5 kWh steps (at least 5 kWh).
 */
export function suggestBatteryKwh(annualSolar: number, annualUse: number, daytimePct: number, usablePct = 90): number {
  if (annualSolar <= 0) return 0;
  const f = monthFlow(annualSolar / 365, annualUse / 365, 1, daytimePct, null);
  const need = Math.min(f.exported, f.imported > 0 ? f.imported : f.exported);
  const nameplate = need / (Math.max(1, usablePct) / 100);
  return Math.max(5, Math.round(nameplate / 5) * 5);
}
