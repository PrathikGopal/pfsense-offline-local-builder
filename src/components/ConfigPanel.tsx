import { RotateCcw } from 'lucide-react';
import {
  COM_PORT_LABELS,
  DEFAULT_CONFIG,
  INSTALLER_DOWNLOAD_URLS,
  INSTALLER_FILENAMES,
  RELEASE_SPECS,
} from '../data/catalog';
import type {
  BaudRate,
  BuildConfig,
  ComPort,
  ConsoleMode,
  HostOS,
  InstallerSourceMode,
  MediaFormat,
  MirrorMode,
  NetgateInstallerVersion,
  PatchStrategy,
  PfSenseVersion,
  PrimaryConsole,
  SignatureMode,
  ValidationIssue,
} from '../types/builder';

interface ConfigPanelProps {
  config: BuildConfig;
  issues: ValidationIssue[];
  onChange: (next: BuildConfig) => void;
  onReset: () => void;
}

const BAUD_RATES: BaudRate[] = ['115200', '57600', '38400', '19200', '9600'];
const COM_PORTS: ComPort[] = ['0x3f8', '0x2f8', '0x3e8', '0x2e8'];

export function ConfigPanel({ config, issues, onChange, onReset }: ConfigPanelProps) {
  const errorByField = (field: keyof BuildConfig) =>
    issues.find((i) => i.severity === 'error' && i.field === field);

  const update = <K extends keyof BuildConfig>(key: K, value: BuildConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const handleVersionChange = (version: PfSenseVersion) => {
    const spec = RELEASE_SPECS[version];
    const nextInstaller = config.installerVersion === 'custom' ? 'custom' : spec.defaultInstaller;
    const nextPath =
      nextInstaller === 'custom'
        ? config.installerPath
        : `./${INSTALLER_FILENAMES[nextInstaller]}`;
    const nextUrl =
      nextInstaller === 'custom'
        ? config.installerDownloadUrl
        : INSTALLER_DOWNLOAD_URLS[nextInstaller];
    const shortVer = version.split('-')[0].replace(/\./g, '');
    onChange({
      ...config,
      version,
      installerVersion: nextInstaller,
      installerPath: nextPath,
      installerDownloadUrl: nextUrl,
      volumeLabel: `PFSENSE_OFFLINE_${shortVer}`,
    });
  };

  const handleInstallerVersionChange = (installerVersion: NetgateInstallerVersion) => {
    const nextPath =
      installerVersion === 'custom'
        ? config.installerPath
        : `./${INSTALLER_FILENAMES[installerVersion]}`;
    const nextUrl =
      installerVersion === 'custom'
        ? config.installerDownloadUrl
        : INSTALLER_DOWNLOAD_URLS[installerVersion];
    const nextVersion =
      installerVersion === '26.10-BETA'
        ? '26.10-BETA'
        : config.version === '26.10-BETA'
        ? '2.9.2-RELEASE'
        : config.version;
    onChange({
      ...config,
      installerVersion,
      version: nextVersion,
      installerPath: nextPath,
      installerDownloadUrl: nextUrl,
    });
  };

  const spec = RELEASE_SPECS[config.version];
  const isDirty = JSON.stringify(config) !== JSON.stringify(DEFAULT_CONFIG);

  const fieldInputClass = (hasError: boolean) =>
    `w-full rounded-lg border px-3 py-2 text-sm text-white placeholder:text-slate-500 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-pf-picton ${
      hasError ? 'border-rose-600 bg-rose-950/40' : 'border-pf-border bg-pf-recessed hover:border-[#2e6395]'
    }`;

  const segmentedBtn = (active: boolean) =>
    `flex-1 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pf-picton ${
      active
        ? 'bg-pf-blumine text-white ring-1 ring-pf-picton/50'
        : 'text-[#a8c2da] hover:text-white'
    }`;

  return (
    <form
      aria-label="Offline installer configuration"
      onSubmit={(e) => e.preventDefault()}
      className="min-w-0 overflow-hidden rounded-xl border border-pf-border bg-pf-surface"
    >
      {/* Top form header */}
      <div className="flex items-center justify-between border-b border-pf-border bg-[#07121f] px-5 py-4">
        <div>
          <h2 className="font-display text-base font-bold text-white">Build Configuration</h2>
          <p className="text-xs text-pf-muted">Changes update script and Docker builds immediately.</p>
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={!isDirty}
          aria-label="Reset configuration to defaults"
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
            isDirty
              ? 'text-pf-picton hover:bg-pf-elephant hover:text-white'
              : 'cursor-not-allowed text-slate-600'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* 01. Release & Source */}
      <fieldset className="min-w-0 overflow-hidden border-b border-pf-border/70 px-5 py-5 space-y-4">
        <legend className="float-left w-full mb-1 font-display text-sm font-semibold text-pf-picton">
          01. Release &amp; Source
        </legend>
        <div className="clear-both space-y-4">
          <div>
            <label htmlFor="pfsense-version" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              pfSense Target Release
            </label>
            <select
              id="pfsense-version"
              value={config.version}
              onChange={(e) => handleVersionChange(e.target.value as PfSenseVersion)}
              className={fieldInputClass(false)}
            >
              <option value="2.9.2-RELEASE">pfSense CE 2.9.2-RELEASE (v1.2-RELEASE)</option>
              <option value="26.10-BETA">pfSense 26.10-BETA (Unified pkgbase)</option>
              <option value="2.8.1-RELEASE">pfSense CE 2.8.1-RELEASE (v1.2-RELEASE)</option>
              <option value="2.8.0-RELEASE">pfSense CE 2.8.0-RELEASE (v1.2-RELEASE)</option>
              <option value="2.7.2-RELEASE">pfSense CE 2.7.2-RELEASE (Legacy)</option>
            </select>
            <p className="mt-1.5 text-xs text-pf-muted">{spec.notes}</p>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Official Netgate Installer
            </span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Netgate Installer version">
              {([
                { id: 'v1.2-RELEASE', label: 'v1.2+' },
                { id: '26.10-BETA', label: '26.10-BETA' },
                { id: 'custom', label: 'Custom' },
              ] as Array<{ id: NetgateInstallerVersion; label: string }>).map((ver) => (
                <button
                  key={ver.id}
                  type="button"
                  aria-pressed={config.installerVersion === ver.id}
                  onClick={() => handleInstallerVersionChange(ver.id)}
                  className={segmentedBtn(config.installerVersion === ver.id)}
                >
                  {ver.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Installer Source Mode
            </span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Installer source mode">
              {([
                { id: 'local', label: 'Local ISO (./input-isos)' },
                { id: 'download', label: 'Auto-Download URL' },
              ] as Array<{ id: InstallerSourceMode; label: string }>).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={config.installerSourceMode === mode.id}
                  onClick={() => update('installerSourceMode', mode.id)}
                  className={`${segmentedBtn(config.installerSourceMode === mode.id)} truncate`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {config.installerSourceMode === 'local' ? (
            <div>
              <label htmlFor="installer-path" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Source Installer ISO Path
              </label>
              <input
                id="installer-path"
                type="text"
                value={config.installerPath}
                onChange={(e) => update('installerPath', e.target.value)}
                placeholder="./netgate-installer-v1.2-RELEASE-amd64.iso"
                className={`${fieldInputClass(Boolean(errorByField('installerPath')))} font-mono text-xs`}
              />
              {errorByField('installerPath') && (
                <p className="mt-1 text-xs text-rose-300">{errorByField('installerPath')?.message}</p>
              )}
            </div>
          ) : (
            <div>
              <label htmlFor="installer-download-url" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Base Installer Download URL (.iso / .iso.gz)
              </label>
              <input
                id="installer-download-url"
                type="url"
                value={config.installerDownloadUrl}
                onChange={(e) => update('installerDownloadUrl', e.target.value)}
                placeholder={INSTALLER_DOWNLOAD_URLS['v1.2-RELEASE']}
                className={`${fieldInputClass(Boolean(errorByField('installerDownloadUrl')))} font-mono text-xs`}
              />
              {errorByField('installerDownloadUrl') && (
                <p className="mt-1 text-xs text-rose-300">{errorByField('installerDownloadUrl')?.message}</p>
              )}
              <p className="mt-1 text-[11px] text-pf-muted">
                Automatically selects the official Netgate/pfSense installer URL for {config.version}. If Store checkout is required, mount the ISO under{' '}
                <code className="font-mono text-pf-picton">./input-isos</code> instead.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="installer-sha256" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Source ISO SHA256 (Optional)
            </label>
            <input
              id="installer-sha256"
              type="text"
              value={config.installerSha256}
              onChange={(e) => update('installerSha256', e.target.value)}
              placeholder="64-character hex checksum to verify before unpack"
              className={`${fieldInputClass(Boolean(errorByField('installerSha256')))} font-mono text-xs`}
            />
            {errorByField('installerSha256') && (
              <p className="mt-1 text-xs text-rose-300">{errorByField('installerSha256')?.message}</p>
            )}
          </div>
        </div>
      </fieldset>

      {/* 02. Media & Console */}
      <fieldset className="min-w-0 overflow-hidden border-b border-pf-border/70 px-5 py-5 space-y-4">
        <legend className="float-left w-full mb-1 font-display text-sm font-semibold text-pf-picton">
          02. Media &amp; Console
        </legend>
        <div className="clear-both space-y-4">
          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Output Media Format</span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Output media format">
              {([
                { id: 'iso', label: 'ISO Only' },
                { id: 'memstick', label: 'Memstick' },
                { id: 'both', label: 'Both (ISO + USB)' },
              ] as Array<{ id: MediaFormat; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={config.mediaFormat === opt.id}
                  onClick={() => update('mediaFormat', opt.id)}
                  className={segmentedBtn(config.mediaFormat === opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Boot &amp; Installer Console</span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Console mode">
              {([
                { id: 'vga', label: 'VGA' },
                { id: 'serial', label: 'Serial' },
                { id: 'both', label: 'Both (Dual)' },
              ] as Array<{ id: ConsoleMode; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={config.consoleMode === opt.id}
                  onClick={() => update('consoleMode', opt.id)}
                  className={segmentedBtn(config.consoleMode === opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {config.consoleMode === 'both' && (
            <div>
              <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Primary Console Preference</span>
              <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Primary console">
                {([
                  { id: 'serial', label: 'Serial First' },
                  { id: 'vga', label: 'VGA First' },
                ] as Array<{ id: PrimaryConsole; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={config.primaryConsole === opt.id}
                    onClick={() => update('primaryConsole', opt.id)}
                    className={`${segmentedBtn(config.primaryConsole === opt.id)} truncate`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(config.consoleMode === 'serial' || config.consoleMode === 'both') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="baud-rate" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                  Serial Baud Rate
                </label>
                <select
                  id="baud-rate"
                  value={config.baudRate}
                  onChange={(e) => update('baudRate', e.target.value as BaudRate)}
                  className={`${fieldInputClass(false)} font-mono text-xs tabular-nums`}
                >
                  {BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate} (8N1)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="com-port" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                  COM Port Address
                </label>
                <select
                  id="com-port"
                  value={config.comPort}
                  onChange={(e) => update('comPort', e.target.value as ComPort)}
                  className={`${fieldInputClass(false)} font-mono text-xs`}
                >
                  {COM_PORTS.map((port) => (
                    <option key={port} value={port}>
                      {COM_PORT_LABELS[port].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="volume-label" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                ISO Volume Label
              </label>
              <input
                id="volume-label"
                type="text"
                maxLength={32}
                value={config.volumeLabel}
                onChange={(e) => update('volumeLabel', e.target.value)}
                className={`${fieldInputClass(Boolean(errorByField('volumeLabel')))} font-mono text-xs`}
              />
              {errorByField('volumeLabel') && (
                <p className="mt-1 text-xs text-rose-300">{errorByField('volumeLabel')?.message}</p>
              )}
            </div>
            <div>
              <label htmlFor="cache-dir" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Persistent Repo Cache Dir
              </label>
              <input
                id="cache-dir"
                type="text"
                value={config.cacheDir}
                onChange={(e) => update('cacheDir', e.target.value)}
                placeholder="./repo-cache"
                className={`${fieldInputClass(Boolean(errorByField('cacheDir')))} font-mono text-xs`}
              />
              {errorByField('cacheDir') && (
                <p className="mt-1 text-xs text-rose-300">{errorByField('cacheDir')?.message}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="output-dir" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Output Directory
            </label>
            <input
              id="output-dir"
              type="text"
              value={config.outputDir}
              onChange={(e) => update('outputDir', e.target.value)}
              className={`${fieldInputClass(Boolean(errorByField('outputDir')))} font-mono text-xs`}
            />
            {errorByField('outputDir') && (
              <p className="mt-1 text-xs text-rose-300">{errorByField('outputDir')?.message}</p>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
            <input
              type="checkbox"
              checked={config.persistConsoleOnTarget}
              onChange={(e) => update('persistConsoleOnTarget', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
            />
            <span>
              Persist chosen console settings into the installed target&apos;s{' '}
              <code className="font-mono text-[11px] text-pf-picton">/boot/loader.conf.local</code> and{' '}
              <code className="font-mono text-[11px] text-pf-picton">/etc/ttys</code>.
            </span>
          </label>
        </div>
      </fieldset>

      {/* 03. Repository Mirror & Trust */}
      <fieldset className="min-w-0 overflow-hidden border-b border-pf-border/70 px-5 py-5 space-y-4">
        <legend className="float-left w-full mb-1 font-display text-sm font-semibold text-pf-picton">
          03. Repository Mirror &amp; Trust
        </legend>
        <div className="clear-both space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mirror-mode" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Build-Time Mirror Discovery
              </label>
              <select
                id="mirror-mode"
                value={config.mirrorMode}
                onChange={(e) => update('mirrorMode', e.target.value as MirrorMode)}
                className={fieldInputClass(false)}
              >
                <option value="srv">Official DNS SRV (pkg.pfsense.org)</option>
                <option value="custom">Custom Pinned Mirror URL</option>
              </select>
            </div>
            <div>
              <label htmlFor="signature-mode" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Catalog Signature Mode
              </label>
              <select
                id="signature-mode"
                value={config.signatureMode}
                onChange={(e) => update('signatureMode', e.target.value as SignatureMode)}
                className={fieldInputClass(false)}
              >
                <option value="netgate-pubkey">Preserve Netgate pubkey</option>
                <option value="local-resign">Local fingerprint re-sign</option>
              </select>
            </div>
          </div>

          {config.mirrorMode === 'custom' && (
            <div>
              <label htmlFor="custom-mirror-url" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Custom Mirror Base URL
              </label>
              <input
                id="custom-mirror-url"
                type="url"
                value={config.customMirrorUrl}
                onChange={(e) => update('customMirrorUrl', e.target.value)}
                placeholder="https://pkg00-atx.netgate.com"
                className={`${fieldInputClass(Boolean(errorByField('customMirrorUrl')))} font-mono text-xs`}
              />
              {errorByField('customMirrorUrl') && (
                <p className="mt-1 text-xs text-rose-300">{errorByField('customMirrorUrl')?.message}</p>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
            <input
              type="checkbox"
              checked={config.fullRepoMirror}
              onChange={(e) => update('fullRepoMirror', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
            />
            <span>
              Mirror the full official repository catalog (~1.3–1.8 GB) so{' '}
              <code className="font-mono text-[11px] text-pf-picton">pkg</code> never breaks on undeclared offline dependencies.
            </span>
          </label>

          <label className="flex items-center gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
            <input
              type="checkbox"
              checked={config.includeBaseDebug}
              onChange={(e) => update('includeBaseDebug', e.target.checked)}
              className="h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
            />
            <span>Include debug kernel symbols (~210 MB extra)</span>
          </label>
        </div>
      </fieldset>

      {/* 04. Host & Hook */}
      <fieldset className="min-w-0 overflow-hidden px-5 py-5 space-y-4">
        <legend className="float-left w-full mb-1 font-display text-sm font-semibold text-pf-picton">
          04. Host &amp; Hook
        </legend>
        <div className="clear-both space-y-4">
          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Build Host Operating System</span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Build host OS">
              {([
                { id: 'linux', label: 'Linux / Docker' },
                { id: 'freebsd', label: 'FreeBSD (makefs + mkimg)' },
              ] as Array<{ id: HostOS; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={config.hostOs === opt.id}
                  onClick={() => update('hostOs', opt.id)}
                  className={segmentedBtn(config.hostOs === opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Offline Repository Patch Strategy</span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Patch strategy">
              {([
                { id: 'file-repo', label: 'Direct file:// URI' },
                { id: 'loopback-http', label: '127.0.0.1 HTTP' },
              ] as Array<{ id: PatchStrategy; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={config.patchStrategy === opt.id}
                  onClick={() => update('patchStrategy', opt.id)}
                  className={segmentedBtn(config.patchStrategy === opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {(config.mediaFormat === 'memstick' || config.mediaFormat === 'both') && config.hostOs === 'freebsd' && (
            <div>
              <label htmlFor="memstick-size" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                Memstick UFS Root Size (MB)
              </label>
              <input
                id="memstick-size"
                type="number"
                min={1024}
                max={32768}
                step={256}
                value={config.memstickSizeMb}
                onChange={(e) => update('memstickSizeMb', Number(e.target.value) || 3072)}
                className={`${fieldInputClass(false)} font-mono text-xs tabular-nums`}
              />
            </div>
          )}

          <div className="space-y-2.5">
            <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.embedConfigXml}
                onChange={(e) => update('embedConfigXml', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>
                Embed a pre-staged <code className="font-mono text-[11px] text-pf-picton">config.xml</code> for unattended restore on first boot.
              </span>
            </label>

            {config.embedConfigXml && (
              <div>
                <label htmlFor="config-xml-path" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
                  Local config.xml Path
                </label>
                <input
                  id="config-xml-path"
                  type="text"
                  value={config.configXmlPath}
                  onChange={(e) => update('configXmlPath', e.target.value)}
                  placeholder="./config.xml"
                  className={`${fieldInputClass(Boolean(errorByField('configXmlPath')))} font-mono text-xs`}
                />
                {errorByField('configXmlPath') && (
                  <p className="mt-1 text-xs text-rose-300">{errorByField('configXmlPath')?.message}</p>
                )}
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.enableOnlineFallback}
                onChange={(e) => update('enableOnlineFallback', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>
                Allow falling back to official online Netgate repositories if{' '}
                <code className="font-mono text-[11px] text-pf-picton">/offline-repo</code> is missing.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.interactivePrompts}
                onChange={(e) => update('interactivePrompts', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>Prompt interactively in terminal when run (asks release, ISO/memstick, VGA/serial/both, baud rate, COM port).</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.standaloneSingleFile}
                onChange={(e) => update('standaloneSingleFile', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>Embed Python repository resolver and dynamic config writers inside a single standalone script.</span>
            </label>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
