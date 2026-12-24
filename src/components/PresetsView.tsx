import { useRef, useState } from 'react';
import { BookmarkPlus, Download, Trash2, Upload } from 'lucide-react';
import type { BuildConfig, BuildPreset } from '../types/builder';
import { downloadTextFile } from '../utils/download';
import { mergeWithDefaultConfig } from '../utils/storage';

interface PresetsViewProps {
  currentConfig: BuildConfig;
  presets: BuildPreset[];
  onSavePreset: (name: string, description: string) => void;
  onLoadPreset: (preset: BuildPreset) => void;
  onDeletePreset: (id: string) => void;
  onImportConfig: (config: BuildConfig) => void;
  embedded?: boolean;
}

export function PresetsView({
  currentConfig,
  presets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportConfig,
  embedded = false,
}: PresetsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const userPresets = presets.filter((p) => !p.builtIn);
  const builtInPresets = presets.filter((p) => p.builtIn);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Enter a preset name before saving.');
      return;
    }
    setFormError(null);
    onSavePreset(trimmedName, description.trim() || `Saved ${currentConfig.version} profile (${currentConfig.mediaFormat}, ${currentConfig.consoleMode}).`);
    setName('');
    setDescription('');
    setStatusMessage(`Saved preset "${trimmedName}".`);
  };

  const handleExportJson = () => {
    const filename = `pfsense-offline-${currentConfig.version}-${currentConfig.consoleMode}.json`;
    downloadTextFile(filename, JSON.stringify(currentConfig, null, 2), 'application/json');
    setStatusMessage(`Exported ${filename}.`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !('version' in parsed)) {
        throw new Error('JSON file does not match a valid build configuration.');
      }
      onImportConfig(mergeWithDefaultConfig(parsed as Partial<BuildConfig>));
      setStatusMessage(`Imported configuration from ${file.name}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to parse JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div id="presets-section" className={`space-y-6 ${embedded ? 'scroll-mt-20 border-t border-pf-border/60 pt-8' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-pf-blumine/70 bg-gradient-to-r from-[#0e273b] via-[#133d61] to-[#081320] p-5 sm:p-6">
        <div>
          {embedded ? (
            <h2 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
              Build Presets
            </h2>
          ) : (
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Build Presets
            </h1>
          )}
          <p className="mt-1 text-sm text-[#c7dcef]">
            Save reusable appliance profiles locally in your browser or transfer them as JSON.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-pf-border bg-[#07111d] px-3.5 py-2 text-xs font-medium text-slate-100 whitespace-nowrap hover:border-pf-picton/60 hover:bg-pf-elephant"
          >
            <Upload className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 rounded-lg border border-pf-border bg-[#07111d] px-3.5 py-2 text-xs font-medium text-slate-100 whitespace-nowrap hover:border-pf-picton/60 hover:bg-pf-elephant"
          >
            <Download className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
            <span>Export Current JSON</span>
          </button>
        </div>
      </div>

      {/* Save current configuration */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-pf-border bg-pf-surface p-5"
      >
        <h2 className="font-display text-sm font-semibold text-white">
          Save Current Configuration
        </h2>
        <p className="mt-0.5 text-xs text-pf-muted">
          <span>{currentConfig.version}</span>
          <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
          <span>{currentConfig.mediaFormat.toUpperCase()}</span>
          <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
          <span>{currentConfig.consoleMode.toUpperCase()}</span>
          <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
          <span>{currentConfig.fullRepoMirror ? 'Full mirror' : 'Base only'}</span>
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="preset-name" className="block text-xs font-medium text-[#d4e5f5] mb-1">
              Preset Name
            </label>
            <input
              id="preset-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g. Branch Rack Dual"
              className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 text-sm text-white placeholder:text-slate-500 hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
            />
          </div>
          <div className="md:col-span-6">
            <label htmlFor="preset-description" className="block text-xs font-medium text-[#d4e5f5] mb-1">
              Description (Optional)
            </label>
            <input
              id="preset-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Hardware target, console wiring, or included packages"
              className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 text-sm text-white placeholder:text-slate-500 hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1e5585] to-[#267ec2] px-4 py-2 text-sm font-medium text-white whitespace-nowrap ring-1 ring-pf-picton/40 hover:from-[#2669a3] hover:to-[#3393db]"
            >
              <BookmarkPlus className="h-4 w-4 text-pf-picton" aria-hidden="true" />
              <span>Save Preset</span>
            </button>
          </div>
        </div>

        {formError && <p className="mt-2 text-xs text-rose-300" role="alert">{formError}</p>}
        {statusMessage && !formError && (
          <p className="mt-2 text-xs text-emerald-300" role="status">{statusMessage}</p>
        )}
      </form>

      {/* Saved user presets */}
      <section aria-labelledby="saved-presets-heading" className="space-y-3">
        <h2 id="saved-presets-heading" className="font-display text-base font-semibold text-white">
          Your Saved Presets ({userPresets.length})
        </h2>
        {userPresets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-pf-border bg-pf-surface/70 px-5 py-8 text-center">
            <p className="text-sm font-medium text-white">No custom presets saved yet.</p>
            <p className="mt-1 text-xs text-pf-muted">
              Use the form above to bookmark your active build configuration in localStorage.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {userPresets.map((preset) => (
              <article
                key={preset.id}
                className="flex flex-col justify-between rounded-xl border border-pf-border bg-pf-surface p-5"
              >
                <div>
                  <h3 className="font-display text-base font-semibold text-white">{preset.name}</h3>
                  <p className="mt-1 text-xs text-[#b7cde2]">{preset.description}</p>
                  <p className="mt-3 text-xs text-pf-muted">
                    <span>{preset.config.version}</span>
                    <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                    <span>{preset.config.mediaFormat.toUpperCase()}</span>
                    <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                    <span>{preset.config.consoleMode.toUpperCase()}</span>
                    <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                    <span>{preset.config.hostOs === 'freebsd' ? 'FreeBSD' : 'Linux'}</span>
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-pf-border/50 pt-3">
                  <button
                    type="button"
                    onClick={() => onLoadPreset(preset)}
                    aria-label={`Load preset ${preset.name}`}
                    className="rounded-lg bg-pf-blumine px-3 py-1.5 text-xs font-medium text-white ring-1 ring-pf-picton/40 hover:bg-pf-blumine-hover"
                  >
                    Load into Builder
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    aria-label={`Delete preset ${preset.name}`}
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Built-in starter presets */}
      <section aria-labelledby="starter-presets-heading" className="space-y-3">
        <h2 id="starter-presets-heading" className="font-display text-base font-semibold text-white">
          Reference Templates
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {builtInPresets.map((preset) => (
            <article
              key={preset.id}
              className="flex flex-col justify-between rounded-xl border border-pf-border bg-pf-surface p-5 transition-colors hover:border-pf-picton/50"
            >
              <div>
                <h3 className="font-display text-base font-semibold text-white">{preset.name}</h3>
                <p className="mt-1 text-xs text-[#b7cde2]">{preset.description}</p>
                <p className="mt-3 text-xs text-pf-muted">
                  <span>{preset.config.version}</span>
                  <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                  <span>{preset.config.mediaFormat.toUpperCase()}</span>
                  <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                  <span>{preset.config.consoleMode.toUpperCase()}</span>
                  <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
                  <span>{preset.config.hostOs === 'freebsd' ? 'FreeBSD' : 'Linux'}</span>
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-pf-border/50 pt-3">
                <button
                  type="button"
                  onClick={() => onLoadPreset(preset)}
                  aria-label={`Load template ${preset.name}`}
                  className="rounded-lg border border-pf-border bg-pf-elephant px-3 py-1.5 text-xs font-medium text-white hover:border-pf-picton/60 hover:bg-pf-blumine"
                >
                  Apply Template
                </button>
                <span className="font-mono text-[11px] text-pf-picton">
                  {preset.config.fullRepoMirror ? 'full mirror' : 'base only'}
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
