import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudSun, Loader2 } from 'lucide-react';
import type { Project } from '../../types';
import { updateEnergy, useSettings } from '../../lib/store';
import { fetchPvWatts } from '../../lib/api';
import {
  MONTHS,
  PERFORMANCE_RATIO,
  TARIFF_LABEL,
  currentAfaSen,
  degradationText,
  energyFor,
  financialsFor,
  monthBill,
  isTouModel,
  maxDemandOf,
  daytimeUsePctOf,
  tariffModelOf,
  touPeakPctOf,
  usesMaxDemandModel,
  type TariffModel,
} from '../../lib/solar';
import { money, num } from '../../lib/format';
import { NumberField, StatCard } from '../../components/ui';
import { CashflowChart, MonthlyProductionChart } from '../../components/Charts';

export default function EnergyTab({ project: p }: { project: Project }) {
  const settings = useSettings();
  const { currency } = settings;
  const e = p.energy;
  const energy = energyFor(p);
  const fin = financialsFor(p, energy);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const runPvWatts = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await fetchPvWatts(p);
      updateEnergy(p.id, { pvwatts: r, usePvWatts: true });
    } catch (x) {
      setErr((x as Error).message);
    }
    setBusy(false);
  };

  if (p.systemKw <= 0) {
    return (
      <div className="card p-8 text-center">
        <p className="font-medium text-slate-800">No system designed yet</p>
        <p className="mt-1 text-sm text-slate-500">Draw the roof in the Design tab to place panels, then come back for the energy estimate.</p>
        <Link to={`/projects/${p.id}/design`} className="btn-primary mt-4">
          Go to Design
        </Link>
      </div>
    );
  }

  const monthly = energy.monthlyKwh.map((kwh, i) => ({ label: MONTHS[i], kwh }));

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Annual production" value={`${num(energy.annualKwh)} kWh`} hint={energy.source === 'pvwatts' ? 'PVWatts (NLR)' : 'Simple estimate'} />
          <StatCard
            label="Bill offset"
            value={energy.consumptionKwh > 0 ? `${num(energy.offsetPct)}%` : '—'}
            hint={energy.consumptionKwh > 0 ? `of ~${num(energy.consumptionKwh)} kWh/yr usage` : 'Add the monthly bill on the Info tab'}
          />
          <StatCard label="Payback" value={fin.paybackYears ? `${num(fin.paybackYears, 1)} yrs` : '> 25 yrs'} hint={`System cost ${money(fin.systemCost, currency)}`} />
          <StatCard label="25-year savings" value={money(fin.savings25, currency)} hint={`Net ${money(fin.netSavings25, currency)}`} />
        </div>

        <section className="card p-5">
          <h3 className="font-semibold text-slate-900">Monthly production</h3>
          <p className="mb-4 text-xs text-slate-500">kWh per month, year 1</p>
          <MonthlyProductionChart data={monthly} />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-xs font-medium text-slate-500">Show as table</summary>
            <div className="mt-2 grid grid-cols-3 gap-x-6 gap-y-1 sm:grid-cols-6">
              {monthly.map((m) => (
                <div key={m.label} className="flex justify-between text-xs">
                  <span className="text-slate-500">{m.label}</span>
                  <span className="tabular-nums">{num(m.kwh)}</span>
                </div>
              ))}
            </div>
          </details>
        </section>

        <section className="card p-5">
          <h3 className="font-semibold text-slate-900">Cumulative savings</h3>
          <p className="mb-4 text-xs text-slate-500">
            Net position after system cost, with panel degradation of {degradationText(e)} and {e.escalation}% tariff escalation
          </p>
          <CashflowChart data={fin.cashflow} currency={currency} />
        </section>
      </div>

      <aside className="space-y-4">
        <section className="card space-y-4 p-5">
          <h3 className="font-semibold text-slate-900">Assumptions</h3>
          <NumberField label="Peak sun hours" suffix="h/day" value={e.peakSunHours} min={0} step={0.1} onChange={(v) => updateEnergy(p.id, { peakSunHours: v })} />
          <div>
            <label className="label" htmlFor="tariff-model">
              Electricity tariff
            </label>
            <select
              id="tariff-model"
              className="input"
              value={tariffModelOf(p)}
              onChange={(ev) => updateEnergy(p.id, { tariffModel: ev.target.value as TariffModel })}
            >
              {[
                ['Domestic (homes)', ['tnb', 'tnb-tou']],
                ['Non-Domestic (shops, offices, factories)', ['lv', 'lv-tou', 'mv', 'mv-tou', 'hv', 'hv-tou']],
                ['Other', ['flat']],
              ].map(([group, models]) => (
                <optgroup key={group as string} label={group as string}>
                  {(models as TariffModel[]).map((m) => (
                    <option key={m} value={m}>
                      {TARIFF_LABEL[m]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {usesMaxDemandModel(tariffModelOf(p)) && (
            <div>
              <NumberField
                label="Maximum demand"
                suffix="kW"
                value={maxDemandOf(p)}
                min={0}
                step={1}
                onChange={(v) => updateEnergy(p.id, { maxDemandKw: Math.max(0, v) })}
              />
              <p className="mt-1 text-xs text-slate-500">
                From the TNB bill. Capacity and network charges are per kW of maximum demand{isTouModel(tariffModelOf(p)) ? ' in the peak period' : ''}, assumed
                unchanged with solar.
              </p>
            </div>
          )}
          {isTouModel(tariffModelOf(p)) && (
            <NumberField
              label="Use in peak hours (2pm–10pm Mon–Fri)"
              suffix="%"
              value={touPeakPctOf(p)}
              min={0}
              step={5}
              onChange={(v) => updateEnergy(p.id, { touPeakPct: Math.min(100, Math.max(0, v)) })}
            />
          )}
          <NumberField
            label={tariffModelOf(p) === 'flat' ? 'Average rate' : 'Average rate (used when no usage is given)'}
            suffix={`${currency}/kWh`}
            value={e.tariff}
            min={0}
            step={0.01}
            onChange={(v) => updateEnergy(p.id, { tariff: v })}
          />
          {energy.consumptionKwh <= 0 && p.monthlyBill > 0 && !p.monthlyKwh && tariffModelOf(p) !== 'flat' && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="status">
              The monthly bill ({money(p.monthlyBill, currency)}) is less than this tariff's fixed charges ({money(monthBill(p, 0), currency)}), so no
              usage can be worked out. Check the tariff{usesMaxDemandModel(tariffModelOf(p)) ? ' and maximum demand' : ''}, or enter the usage in kWh.
            </p>
          )}
          {energy.consumptionKwh > 0 && (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
              Usage {num(energy.consumptionKwh / 12)} kWh/month → bill about{' '}
              <span className="font-medium text-slate-700">{money(monthBill(p, energy.consumptionKwh / 12, settings.fixedCharge), currency)}</span> a month
              {tariffModelOf(p) !== 'flat' ? ` (AFA ${num(currentAfaSen(), 2)} sen/kWh, before taxes)` : ''}.
            </p>
          )}
          <div>
            <label className="label" htmlFor="export-credit">
              Exported solar
            </label>
            <select
              id="export-credit"
              className="input"
              value={e.exportRate == null ? 'net' : 'paid'}
              onChange={(ev) => updateEnergy(p.id, { exportRate: ev.target.value === 'net' ? undefined : (e.exportRate ?? 0) })}
            >
              <option value="net">Net metering: each exported kWh offsets one bought</option>
              <option value="paid">Paid per kWh exported (or nothing)</option>
            </select>
          </div>
          {e.exportRate != null && (
            <NumberField
              label="Paid for each exported kWh"
              suffix={`${currency}/kWh`}
              value={e.exportRate}
              min={0}
              step={0.01}
              onChange={(v) => updateEnergy(p.id, { exportRate: Math.max(0, v) })}
            />
          )}
          {e.exportRate != null && (
            <NumberField
              label="Use while the sun is up"
              suffix="%"
              value={daytimeUsePctOf(p)}
              min={0}
              step={5}
              onChange={(v) => updateEnergy(p.id, { daytimeUsePct: Math.min(100, Math.max(0, v)) })}
            />
          )}
          <NumberField label="Installed price" suffix={`${currency}/W`} value={e.pricePerWatt} min={0} step={0.05} onChange={(v) => updateEnergy(p.id, { pricePerWatt: v })} />
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Degradation, year 1"
              suffix="%"
              value={e.firstYearDegradation ?? e.degradation}
              min={0}
              step={0.1}
              onChange={(v) => updateEnergy(p.id, { firstYearDegradation: v })}
            />
            <NumberField label="Then per year" suffix="%/yr" value={e.degradation} min={0} step={0.01} onChange={(v) => updateEnergy(p.id, { degradation: v })} />
            <NumberField label="Tariff rise" suffix="%/yr" value={e.escalation} min={0} step={0.1} onChange={(v) => updateEnergy(p.id, { escalation: v })} />
          </div>
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            Simple model: {num(p.systemKw, 2)} kWp × {e.peakSunHours} h × 365 × {PERFORMANCE_RATIO} ={' '}
            <span className="font-medium text-slate-700">{num(p.systemKw * e.peakSunHours * 365 * PERFORMANCE_RATIO)} kWh/yr</span>
          </p>
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-center gap-2">
            <CloudSun className="h-5 w-5 text-brand-500" />
            <h3 className="font-semibold text-slate-900">PVWatts</h3>
          </div>
          <p className="text-xs text-slate-500">
            Uses weather data for this location via the site's serverless function. Requires <code>NREL_API_KEY</code> to be set in the hosting environment.
          </p>
          <button className="btn-secondary w-full" onClick={runPvWatts} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {e.pvwatts ? 'Refresh PVWatts estimate' : 'Get PVWatts estimate'}
          </button>
          {err && <p className="text-xs text-red-600">{err}</p>}
          {e.pvwatts && (
            <label className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm">
              <span>
                Use PVWatts ({num(e.pvwatts.annual)} kWh/yr)
                <span className="block text-xs text-slate-500">Size may have changed since fetch — refresh to update.</span>
              </span>
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-500"
                checked={e.usePvWatts}
                onChange={(ev) => updateEnergy(p.id, { usePvWatts: ev.target.checked })}
              />
            </label>
          )}
        </section>
      </aside>
    </div>
  );
}
