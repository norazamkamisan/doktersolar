import { BatteryCharging, Info } from 'lucide-react';
import type { Project, ProjectBattery } from '../types';
import { updateProject, useSettings } from '../lib/store';
import { annualUsageKwh, batteryPrice, batterySpecOf, daytimeUsePctOf, energyFor, financialsFor, isNetMetering } from '../lib/solar';
import { backupHours, suggestBatteryKwh, usableKwh } from '../lib/battery';
import { money, num } from '../lib/format';
import { NumberField } from './ui';

/** Typical battery inverter power for a capacity: about half the kWh, 3 kW at least. */
const suggestKw = (kwh: number) => Math.max(3, Math.round(kwh / 2));

/** Design tab: add battery storage (BESS) to the project, with size, model and price. */
export default function BatteryCard({ project: p }: { project: Project }) {
  const s = useSettings();
  const b = p.battery;
  const energy = energyFor(p);
  const suggested = suggestBatteryKwh(energy.annualKwh, annualUsageKwh(p), daytimeUsePctOf(p));
  const set = (patch: Partial<ProjectBattery>) => updateProject(p.id, (cur) => (cur.battery ? { battery: { ...cur.battery, ...patch } } : {}));

  const add = () => {
    const kwh = suggested || 10;
    updateProject(p.id, {
      battery: {
        kwh,
        kw: suggestKw(kwh),
        usablePct: 90,
        efficiencyPct: 90,
        pricePerKwh: s.batteryPricePerKwh,
        brand: s.batteryBrand || undefined,
        model: s.batteryModel || undefined,
        backupLoadKw: 1,
      },
    });
  };

  // what the battery adds to the first year's savings (only where exports earn less than a bought kWh)
  const yearOneGain = (() => {
    if (!b || isNetMetering(p)) return 0;
    const withB = financialsFor(p, energy).firstYearSavings;
    const without = financialsFor({ ...p, battery: undefined }, energy).firstYearSavings;
    return withB - without;
  })();

  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900">
          <BatteryCharging className="h-5 w-5 text-brand-500" /> Battery storage (BESS)
        </h3>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            className="h-4 w-4 accent-brand-500"
            checked={!!b}
            onChange={(e) => (e.target.checked ? add() : updateProject(p.id, { battery: undefined }))}
          />
          Include
        </label>
      </div>

      {!b ? (
        <p className="text-sm text-slate-500">
          Add a battery to store spare daytime solar for the evening and keep essential loads on during a power cut.
          {suggested > 0 && ` Suggested size for this home: about ${suggested} kWh.`}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Capacity" suffix="kWh" value={b.kwh} min={1} step={0.1} onChange={(v) => set({ kwh: Math.max(0, v) })} />
            <NumberField label="Power" suffix="kW" value={b.kw} min={1} step={0.1} onChange={(v) => set({ kw: Math.max(0, v) })} />
          </div>
          {suggested > 0 && suggested !== b.kwh && (
            <button type="button" className="text-xs font-medium text-brand-600 hover:text-brand-700" onClick={() => set({ kwh: suggested, kw: suggestKw(suggested) })}>
              Use suggested size: {suggested} kWh (the day's spare solar, capped by evening use)
            </button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor={`bat-brand-${p.id}`}>
                Brand
              </label>
              <input id={`bat-brand-${p.id}`} className="input" value={b.brand ?? ''} placeholder="e.g. Sungrow" onChange={(e) => set({ brand: e.target.value || undefined })} />
            </div>
            <div>
              <label className="label" htmlFor={`bat-model-${p.id}`}>
                Model
              </label>
              <input id={`bat-model-${p.id}`} className="input" value={b.model ?? ''} placeholder="e.g. SBR096" onChange={(e) => set({ model: e.target.value || undefined })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Price per kWh" suffix="RM" value={b.pricePerKwh} min={0} step={50} onChange={(v) => set({ pricePerKwh: Math.max(0, v) })} />
            <div>
              <label className="label" htmlFor={`bat-price-${p.id}`}>
                Total battery price
              </label>
              <input
                id={`bat-price-${p.id}`}
                className="input"
                type="number"
                inputMode="decimal"
                min={0}
                value={b.price ?? ''}
                placeholder={num(b.kwh * b.pricePerKwh)}
                onChange={(e) => set({ price: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Essential loads in a power cut" suffix="kW" value={b.backupLoadKw ?? 1} min={0} step={0.1} onChange={(v) => set({ backupLoadKw: Math.max(0, v) })} />
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <p className="text-xs text-slate-500">Backup</p>
              <p className="font-semibold tabular-nums text-slate-900">about {num(backupHours(batterySpecOf(p)!, b.backupLoadKw ?? 1), 1)} h</p>
            </div>
          </div>
          <details>
            <summary className="cursor-pointer text-xs text-slate-500">Battery details</summary>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <NumberField label="Usable capacity" suffix="%" value={b.usablePct} min={50} step={1} onChange={(v) => set({ usablePct: Math.min(100, Math.max(1, v)) })} />
              <NumberField label="Round-trip efficiency" suffix="%" value={b.efficiencyPct} min={50} step={1} onChange={(v) => set({ efficiencyPct: Math.min(100, Math.max(1, v)) })} />
            </div>
            <p className="mt-1 text-xs text-slate-500">Usable: {num(usableKwh(batterySpecOf(p)!), 1)} kWh of {num(b.kwh, 1)} kWh.</p>
          </details>

          <dl className="space-y-1.5 border-t border-slate-100 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Battery price</dt>
              <dd className="font-medium tabular-nums">{money(batteryPrice(p), s.currency)}</dd>
            </div>
            {!isNetMetering(p) && (
              <div className="flex justify-between">
                <dt className="text-slate-500">Adds to year-1 savings</dt>
                <dd className="font-medium tabular-nums text-emerald-700">{money(yearOneGain, s.currency)}</dd>
              </div>
            )}
          </dl>
          {isNetMetering(p) && (
            <p className="flex gap-2 rounded-lg bg-sky-50 p-3 text-xs text-sky-800">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              With full net metering, every exported kWh already offsets one bought, so the battery adds backup but no bill savings. If the
              customer's scheme pays less for exported solar, set the export credit on the Energy tab.
            </p>
          )}
        </>
      )}
    </section>
  );
}
