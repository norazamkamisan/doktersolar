import { useRef } from 'react';
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import { resetDemoData, updateSettings, useSettings } from '../lib/store';
import { useMe, useSyncStatus } from '../lib/sync';
import { CURRENCIES } from '../lib/format';
import { Field, NumberField, PageHeader } from '../components/ui';
import { BrandLogo } from '../components/Logo';
import OpenSolarImportCard from '../components/OpenSolarImportCard';
import ProposalSettings from '../components/ProposalSettings';
import PhotosDriveSettings from '../components/PhotosDriveSettings';
import CostingSettings from '../components/CostingSettings';
import SalesTeamSettings from '../components/Salespeople';
import AdminLogins from '../components/AdminLogins';

/** Read an image file, downscale it to fit 400×160 and return a base64 data URL. */
function fileToLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const src = reader.result as string;
      if (file.type === 'image/svg+xml') return resolve(src);
      const img = new Image();
      img.onerror = () => reject(new Error('Not a valid image'));
      img.onload = () => {
        const scale = Math.min(1, 400 / img.width, 160 / img.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export default function SettingsPage() {
  const me = useMe();
  if (me.role === 'sales') {
    return (
      <div className="mx-auto max-w-4xl p-4 sm:p-6">
        <PageHeader title="Settings" />
        <p className="card p-5 text-sm text-slate-600">Settings are managed by your admin.</p>
      </div>
    );
  }
  return <AdminSettings />;
}

function AdminSettings() {
  const s = useSettings();
  const sync = useSyncStatus();
  const fileRef = useRef<HTMLInputElement>(null);

  const onLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return alert('Please choose an image under 2 MB.');
    try {
      updateSettings({ logo: await fileToLogo(file) });
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <PageHeader title="Settings" subtitle="Changes save automatically to this browser." />

      <div className="space-y-6">
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold text-slate-900">Company</h2>
          <p className="mb-5 text-sm text-slate-500">Shown on proposals.</p>
          <div className="mb-5 flex flex-wrap items-center gap-4">
            <div className="flex h-20 min-w-[180px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4">
              <BrandLogo size="lg" />
            </div>
            <div className="flex gap-2">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onLogo} />
              <button className="btn-secondary" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="h-4 w-4" /> Upload logo
              </button>
              {s.logo && (
                <button className="btn-ghost" onClick={() => updateSettings({ logo: null })}>
                  <Trash2 className="h-4 w-4" /> Remove
                </button>
              )}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name" value={s.companyName} onChange={(e) => updateSettings({ companyName: e.target.value })} />
            <Field label="Company website" value={s.companyWebsite} onChange={(e) => updateSettings({ companyWebsite: e.target.value })} />
            <Field label="Company email" type="email" value={s.companyEmail} onChange={(e) => updateSettings({ companyEmail: e.target.value })} />
            <Field label="Company phone" value={s.companyPhone} onChange={(e) => updateSettings({ companyPhone: e.target.value })} />
            <div className="sm:col-span-2">
              <label className="label">Company address</label>
              <textarea className="input leading-relaxed" rows={3} value={s.companyAddress} onChange={(e) => updateSettings({ companyAddress: e.target.value })} />
            </div>
          </div>
          <h3 className="mt-6 font-medium text-slate-900">Prepared by (default)</h3>
          <p className="mb-3 text-sm text-slate-500">Used on proposals when no salesperson is picked for the project.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Your name" value={s.userName} onChange={(e) => updateSettings({ userName: e.target.value })} />
            <Field label="Your phone" value={s.userPhone} onChange={(e) => updateSettings({ userPhone: e.target.value })} />
            <Field label="Your email" type="email" value={s.userEmail} onChange={(e) => updateSettings({ userEmail: e.target.value })} />
          </div>
          <SalesTeamSettings s={s} />
          <AdminLogins />
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold text-slate-900">Defaults for new projects</h2>
          <p className="mb-5 text-sm text-slate-500">Existing projects keep their own values (edit them in each project's Design / Energy tab).</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Currency</label>
              <select className="input" value={s.currency} onChange={(e) => updateSettings({ currency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.label}
                  </option>
                ))}
              </select>
            </div>
            <NumberField label="Default panel wattage" suffix="W" value={s.defaultPanelWattage} min={50} onChange={(v) => updateSettings({ defaultPanelWattage: v })} />
            <NumberField label="Price per watt (installed)" suffix={`${s.currency}/W`} value={s.pricePerWatt} min={0} step={0.05} onChange={(v) => updateSettings({ pricePerWatt: v })} />
            <NumberField label="Average electricity rate" suffix={`${s.currency}/kWh`} value={s.tariff} min={0} step={0.01} onChange={(v) => updateSettings({ tariff: v })} />
            <div>
              <NumberField label="TNB AFA rate (update monthly)" suffix="sen/kWh" value={s.afaSen} step={0.01} onChange={(v) => updateSettings({ afaSen: v })} />
              <p className="mt-1 text-xs text-slate-500">Automatic Fuel Adjustment for the current month, from TNB. Used for every project's bills.</p>
            </div>
            <NumberField label="Peak sun hours" suffix="h/day" value={s.peakSunHours} min={0} step={0.1} onChange={(v) => updateSettings({ peakSunHours: v })} />
            <NumberField label="Panel length" suffix="m" value={s.defaultPanelLength} min={0.3} step={0.001} onChange={(v) => updateSettings({ defaultPanelLength: v })} />
            <NumberField label="Panel width" suffix="m" value={s.defaultPanelWidth} min={0.3} step={0.001} onChange={(v) => updateSettings({ defaultPanelWidth: v })} />
            <NumberField
              label="Degradation, year 1"
              suffix="%"
              value={s.firstYearDegradation}
              min={0}
              step={0.1}
              onChange={(v) => updateSettings({ firstYearDegradation: v })}
            />
            <NumberField label="Degradation, then per year" suffix="%/yr" value={s.degradation} min={0} step={0.01} onChange={(v) => updateSettings({ degradation: v })} />
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold text-slate-900">Equipment & warranties</h2>
          <p className="mb-5 text-sm text-slate-500">Shown on every proposal and quotation.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Panel brand" value={s.panelBrand} placeholder="e.g. Trina Solar" onChange={(e) => updateSettings({ panelBrand: e.target.value })} />
            <Field label="Panel model" value={s.panelModel} placeholder="e.g. TSM-620NE19R" onChange={(e) => updateSettings({ panelModel: e.target.value })} />
            <NumberField
              label="Panel product warranty"
              suffix="years"
              value={s.panelWarrantyYears}
              min={0}
              step={1}
              onChange={(v) => updateSettings({ panelWarrantyYears: Math.max(0, Math.round(v)) })}
            />
            <NumberField
              label="Panel performance warranty"
              suffix="years"
              value={s.performanceWarrantyYears}
              min={0}
              step={1}
              onChange={(v) => updateSettings({ performanceWarrantyYears: Math.max(0, Math.round(v)) })}
            />
            <Field label="Inverter brand" value={s.inverter} onChange={(e) => updateSettings({ inverter: e.target.value })} />
            <NumberField
              label="Inverter product warranty"
              suffix="years"
              value={s.inverterWarrantyYears}
              min={0}
              step={1}
              onChange={(v) => updateSettings({ inverterWarrantyYears: Math.max(0, Math.round(v)) })}
            />
          </div>
          <h3 className="mb-3 mt-6 font-medium text-slate-900">Battery storage (BESS)</h3>
          <p className="mb-3 text-sm text-slate-500">Used when a battery is added to a project (Design tab); each project can change them.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Battery brand" value={s.batteryBrand} placeholder="e.g. Sungrow" onChange={(e) => updateSettings({ batteryBrand: e.target.value })} />
            <Field label="Battery model" value={s.batteryModel} placeholder="e.g. SBR096" onChange={(e) => updateSettings({ batteryModel: e.target.value })} />
            <NumberField
              label="Battery price per kWh (installed)"
              suffix={`${s.currency}/kWh`}
              value={s.batteryPricePerKwh}
              min={0}
              step={50}
              onChange={(v) => updateSettings({ batteryPricePerKwh: Math.max(0, v) })}
            />
            <NumberField
              label="Battery warranty"
              suffix="years"
              value={s.batteryWarrantyYears}
              min={0}
              step={1}
              onChange={(v) => updateSettings({ batteryWarrantyYears: Math.max(0, Math.round(v)) })}
            />
          </div>
        </section>

        <ProposalSettings s={s} />

        <PhotosDriveSettings />

        <CostingSettings />

        <OpenSolarImportCard />

        {/* With shared Google Drive storage a reset would replace everyone's data, so it's only offered for browser-only data. */}
        {sync.state === 'local' && <section className="card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <h2 className="font-semibold text-slate-900">Demo data</h2>
            <p className="text-sm text-slate-500">Restore the 5 sample projects and default settings. Your changes will be lost.</p>
          </div>
          <button
            className="btn-danger"
            onClick={() => confirm('Reset all projects and settings to the demo data?') && resetDemoData()}
          >
            <RotateCcw className="h-4 w-4" /> Reset demo data
          </button>
        </section>}
      </div>
    </div>
  );
}
