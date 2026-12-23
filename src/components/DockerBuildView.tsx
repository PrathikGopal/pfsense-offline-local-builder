import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Container,
  Copy,
  Download,
  FileCode2,
  HardDrive,
  Play,
  RefreshCw,
  Square,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  COM_PORT_LABELS,
  INSTALLER_DOWNLOAD_URLS,
  INSTALLER_FILENAMES,
  RELEASE_SPECS,
} from '../data/catalog';
import {
  DOCKER_COMPOSE_TEXT,
  DOCKER_QUICKSTART_CMD,
  DOCKERFILE_TEXT,
} from '../data/dockerTemplates';
import type {
  BaudRate,
  BuildConfig,
  BuildHealthResponse,
  BuildJob,
  ComPort,
  ConsoleMode,
  InstallerSourceMode,
  MediaFormat,
  PfSenseVersion,
  PrimaryConsole,
} from '../types/builder';
import { copyToClipboard, downloadTextFile } from '../utils/download';

interface DockerBuildViewProps {
  config: BuildConfig;
  errorCount: number;
  configXmlContent: string;
  configXmlName: string;
  onChangeConfig: (next: BuildConfig) => void;
  onChangeConfigXml: (content: string, name: string) => void;
  onDownloadScript: () => void;
  onOpenArtifacts: () => void;
  onNotify: (msg: string) => void;
}

const BAUD_RATES: BaudRate[] = ['115200', '57600', '38400', '19200', '9600'];
const COM_PORTS: ComPort[] = ['0x3f8', '0x2f8', '0x3e8', '0x2e8'];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function DockerBuildView({
  config,
  errorCount,
  configXmlContent,
  configXmlName,
  onChangeConfig,
  onChangeConfigXml,
  onDownloadScript,
  onOpenArtifacts,
  onNotify,
}: DockerBuildViewProps) {
  const [health, setHealth] = useState<BuildHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [selectedIso, setSelectedIso] = useState<string>(
    config.installerVersion === '26.10-BETA'
      ? INSTALLER_FILENAMES['26.10-BETA']
      : INSTALLER_FILENAMES['v1.2-RELEASE']
  );
  const [runMode, setRunMode] = useState<'full' | 'dry-run'>('full');

  const [builds, setBuilds] = useState<BuildJob[]>([]);
  const [activeBuildId, setActiveBuildId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [activeFileTab, setActiveFileTab] = useState<'dockerfile' | 'compose'>('dockerfile');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const logEndRef = useRef<HTMLPreElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (config.installerVersion === '26.10-BETA') {
      setSelectedIso(INSTALLER_FILENAMES['26.10-BETA']);
    } else if (config.installerVersion === 'v1.2-RELEASE') {
      setSelectedIso(INSTALLER_FILENAMES['v1.2-RELEASE']);
    }
  }, [config.installerVersion]);

  const loadHealthAndBuilds = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const [hRes, bRes] = await Promise.all([fetch('/api/health'), fetch('/api/builds')]);
      if (!hRes.ok) throw new Error(`Health check returned ${hRes.status}`);
      const hData = (await hRes.json()) as BuildHealthResponse;
      setHealth(hData);
      if (bRes.ok) {
        const bData = (await bRes.json()) as { builds: BuildJob[] };
        setBuilds(bData.builds);
        setActiveBuildId((prev) => prev ?? (bData.builds[0]?.id ?? null));
      }
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach builder backend.');
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealthAndBuilds();
  }, [loadHealthAndBuilds]);

  const activeBuild = builds.find((b) => b.id === activeBuildId) ?? null;

  // Live SSE stdout/stderr log streaming with polling fallback
  useEffect(() => {
    if (!activeBuild || (activeBuild.status !== 'running' && activeBuild.status !== 'queued')) {
      return;
    }

    let closed = false;
    let pollTimer: number | null = null;
    const jobId = activeBuild.id;

    const startFallbackPoll = () => {
      if (pollTimer !== null || closed) return;
      pollTimer = window.setInterval(async () => {
        try {
          const res = await fetch(`/api/builds/${jobId}`);
          if (!res.ok) return;
          const updated = (await res.json()) as BuildJob;
          setBuilds((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
          if (updated.status !== 'running' && updated.status !== 'queued' && pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
        } catch {
          // Ignore transient poll errors
        }
      }, 1500);
    };

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/builds/${jobId}/stream`);
        es.addEventListener('snapshot', (ev) => {
          const data = JSON.parse((ev as MessageEvent).data) as Partial<BuildJob>;
          setBuilds((prev) =>
            prev.map((j) =>
              j.id === jobId
                ? {
                    ...j,
                    status: data.status ?? j.status,
                    logs: Array.isArray(data.logs) ? data.logs : j.logs,
                    outputs: Array.isArray(data.outputs) ? data.outputs : j.outputs,
                    exitCode: data.exitCode,
                    error: data.error,
                    finishedAt: data.finishedAt,
                  }
                : j
            )
          );
        });
        es.addEventListener('log', (ev) => {
          const data = JSON.parse((ev as MessageEvent).data) as { line?: string };
          if (!data.line) return;
          setBuilds((prev) =>
            prev.map((j) =>
              j.id === jobId ? { ...j, logs: [...j.logs.slice(-1499), data.line!] } : j
            )
          );
        });
        es.addEventListener('status', (ev) => {
          const data = JSON.parse((ev as MessageEvent).data) as Partial<BuildJob>;
          setBuilds((prev) =>
            prev.map((j) =>
              j.id === jobId
                ? {
                    ...j,
                    status: data.status ?? j.status,
                    exitCode: data.exitCode,
                    error: data.error,
                    finishedAt: data.finishedAt,
                    outputs: Array.isArray(data.outputs) ? data.outputs : j.outputs,
                  }
                : j
            )
          );
          if (data.status && data.status !== 'running' && data.status !== 'queued') {
            es?.close();
          }
        });
        es.onerror = () => {
          es?.close();
          startFallbackPoll();
        };
      } catch {
        startFallbackPoll();
      }
    } else {
      startFallbackPoll();
    }

    return () => {
      closed = true;
      es?.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [activeBuild?.id, activeBuild?.status]);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollTop = logEndRef.current.scrollHeight;
    }
  }, [activeBuild?.logs.length]);

  const handleVersionChange = (version: PfSenseVersion) => {
    const spec = RELEASE_SPECS[version];
    const nextInstaller = spec.defaultInstaller;
    const shortVer = version.split('-')[0].replace(/\./g, '');
    onChangeConfig({
      ...config,
      version,
      installerVersion: nextInstaller,
      installerPath: `./${INSTALLER_FILENAMES[nextInstaller]}`,
      installerDownloadUrl: INSTALLER_DOWNLOAD_URLS[nextInstaller],
      volumeLabel: `PFSENSE_OFFLINE_${shortVer}`,
    });
  };

  const handleConfigXmlUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      setActionError('config.xml must be 256 KB or smaller.');
      return;
    }
    const text = await file.text();
    if (!/<pfsense[\s>]/i.test(text)) {
      setActionError('Selected file does not look like a pfSense config.xml (<pfsense> tag missing).');
      return;
    }
    setActionError(null);
    onChangeConfigXml(text, file.name);
    onChangeConfig({ ...config, embedConfigXml: true, configXmlPath: file.name });
    onNotify(`Staged ${file.name} for embedding`);
  };

  const startBuild = async (dryRun: boolean) => {
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/builds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config,
          installerFile: selectedIso,
          configXmlContent: config.embedConfigXml ? configXmlContent : '',
          dryRun,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || `Build request failed (${res.status}).`);
        return;
      }
      const created = data as BuildJob;
      setBuilds((prev) => [created, ...prev.filter((j) => j.id !== created.id)]);
      setActiveBuildId(created.id);
      onNotify(dryRun ? 'Started dry-run plan check' : 'Started local Docker offline build');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to start build job.');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelBuild = async (id: string) => {
    try {
      const res = await fetch(`/api/builds/${id}/cancel`, { method: 'POST' });
      if (!res.ok) return;
      const updated = (await res.json()) as BuildJob;
      setBuilds((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      onNotify('Build cancellation requested');
    } catch {
      // Ignore cancel errors
    }
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const isoChoices = health?.installers.length
    ? [
        ...new Set([
          ...health.installers.map((i) => i.name),
          INSTALLER_FILENAMES['v1.2-RELEASE'],
          INSTALLER_FILENAMES['26.10-BETA'],
        ]),
      ]
    : [INSTALLER_FILENAMES['v1.2-RELEASE'], INSTALLER_FILENAMES['26.10-BETA']];

  const hasSelectedIsoOnDisk = Boolean(health?.installers.some((i) => i.name === selectedIso));
  const isDryRun = runMode === 'dry-run';

  const canStart =
    !submitting &&
    errorCount === 0 &&
    (isDryRun ||
      (Boolean(health?.readyToBuild) &&
        (config.installerSourceMode === 'download' || hasSelectedIsoOnDisk)));

  const segmentedBtn = (active: boolean) =>
    `flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap truncate transition-colors focus-visible:outline-2 focus-visible:outline-sky-700 ${
      active
        ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
        : 'text-slate-600 hover:text-slate-900'
    }`;

  return (
    <div id="docker-runner" className="space-y-6">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Local Docker Image Builder
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Compile full offline ISO and USB memstick media for{' '}
            <strong className="font-semibold text-slate-800">pfSense CE 2.9.2-RELEASE</strong> and{' '}
            <strong className="font-semibold text-slate-800">pfSense 26.10-BETA (pkgbase)</strong>{' '}
            directly inside this container using mounted local volumes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onDownloadScript}
            disabled={errorCount > 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Script</span>
          </button>
          <button
            type="button"
            onClick={() => void loadHealthAndBuilds()}
            disabled={healthLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Host</span>
          </button>
        </div>
      </div>

      {/* Main workspace: Controls (left) + Live Console & Artifacts (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Primary Docker Build Controls */}
        <section className="min-w-0 lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Build Options</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Synced with the Builder tab. Runs directly inside Docker.
              </p>
            </div>
            <Container className="h-5 w-5 shrink-0 text-sky-700" aria-hidden="true" />
          </div>

          {/* Target Release */}
          <div>
            <label htmlFor="docker-release-select" className="block text-xs font-medium text-slate-700 mb-1.5">
              Target Release
            </label>
            <select
              id="docker-release-select"
              value={config.version}
              onChange={(e) => handleVersionChange(e.target.value as PfSenseVersion)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700"
            >
              <option value="2.9.2-RELEASE">pfSense CE 2.9.2-RELEASE (v1.2+ Installer)</option>
              <option value="26.10-BETA">pfSense 26.10-BETA (Unified pkgbase)</option>
              <option value="2.8.1-RELEASE">pfSense CE 2.8.1-RELEASE (v1.2+ Installer)</option>
              <option value="2.8.0-RELEASE">pfSense CE 2.8.0-RELEASE (v1.2+ Installer)</option>
              <option value="2.7.2-RELEASE">pfSense CE 2.7.2-RELEASE (Legacy)</option>
            </select>
          </div>

          {/* Source Mode */}
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Installer Source</span>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Docker installer source mode">
              {([
                { id: 'local', label: 'Local ISO (./input-isos)' },
                { id: 'download', label: 'Auto-Download URL' },
              ] as Array<{ id: InstallerSourceMode; label: string }>).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={config.installerSourceMode === mode.id}
                  onClick={() => onChangeConfig({ ...config, installerSourceMode: mode.id })}
                  className={segmentedBtn(config.installerSourceMode === mode.id)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {config.installerSourceMode === 'local' ? (
            <div>
              <label htmlFor="docker-iso-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                Source Netgate Installer ISO
              </label>
              <select
                id="docker-iso-select"
                value={selectedIso}
                onChange={(e) => setSelectedIso(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700"
              >
                {isoChoices.map((name) => {
                  const present = health?.installers.some((i) => i.name === name);
                  return (
                    <option key={name} value={name}>
                      {name} {present ? '(found on disk)' : '(not in input dir yet)'}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="docker-installer-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                Auto-Download URL (.iso / .iso.gz)
              </label>
              <input
                id="docker-installer-url"
                type="url"
                value={config.installerDownloadUrl}
                onChange={(e) => onChangeConfig({ ...config, installerDownloadUrl: e.target.value })}
                placeholder={INSTALLER_DOWNLOAD_URLS['v1.2-RELEASE']}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700"
              />
            </div>
          )}

          {/* Optional SHA256 */}
          <div>
            <label htmlFor="docker-sha256" className="block text-xs font-medium text-slate-700 mb-1.5">
              Source ISO SHA256 Pin (Optional)
            </label>
            <input
              id="docker-sha256"
              type="text"
              value={config.installerSha256}
              onChange={(e) => onChangeConfig({ ...config, installerSha256: e.target.value })}
              placeholder="64 hex chars to verify checksum"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-sky-700"
            />
          </div>

          {/* Media Format & Console */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Media Format</span>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Media format">
                {([
                  { id: 'iso', label: 'ISO' },
                  { id: 'memstick', label: 'IMG' },
                  { id: 'both', label: 'Both' },
                ] as Array<{ id: MediaFormat; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={config.mediaFormat === opt.id}
                    onClick={() => onChangeConfig({ ...config, mediaFormat: opt.id })}
                    className={segmentedBtn(config.mediaFormat === opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Console Mode</span>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Console mode">
                {([
                  { id: 'vga', label: 'VGA' },
                  { id: 'serial', label: 'Serial' },
                  { id: 'both', label: 'Dual' },
                ] as Array<{ id: ConsoleMode; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={config.consoleMode === opt.id}
                    onClick={() => onChangeConfig({ ...config, consoleMode: opt.id })}
                    className={segmentedBtn(config.consoleMode === opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(config.consoleMode === 'serial' || config.consoleMode === 'both') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="docker-baud" className="block text-xs font-medium text-slate-700 mb-1">
                  Baud Rate
                </label>
                <select
                  id="docker-baud"
                  value={config.baudRate}
                  onChange={(e) => onChangeConfig({ ...config, baudRate: e.target.value as BaudRate })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                >
                  {BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="docker-com" className="block text-xs font-medium text-slate-700 mb-1">
                  COM Port
                </label>
                <select
                  id="docker-com"
                  value={config.comPort}
                  onChange={(e) => onChangeConfig({ ...config, comPort: e.target.value as ComPort })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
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

          {config.consoleMode === 'both' && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">Primary Dual Console</span>
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
                {(['serial', 'vga'] as PrimaryConsole[]).map((prim) => (
                  <button
                    key={prim}
                    type="button"
                    aria-pressed={config.primaryConsole === prim}
                    onClick={() => onChangeConfig({ ...config, primaryConsole: prim })}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                      config.primaryConsole === prim
                        ? 'bg-white text-sky-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    {prim === 'serial' ? 'Serial First' : 'VGA First'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Checkboxes: persist console + full mirror */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.persistConsoleOnTarget}
                onChange={(e) =>
                  onChangeConfig({ ...config, persistConsoleOnTarget: e.target.checked })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
              />
              <span>
                Persist console to target <code className="font-mono text-[11px]">/boot/loader.conf.local</code> &amp;{' '}
                <code className="font-mono text-[11px]">/etc/ttys</code>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.fullRepoMirror}
                onChange={(e) => onChangeConfig({ ...config, fullRepoMirror: e.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
              />
              <span>Mirror full official pkg/pkgbase repo into cache (~1.3–1.8 GB)</span>
            </label>
          </div>

          {/* Optional config.xml embedding */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                <FileCode2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Embed config.xml (Optional)</span>
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                onChange={(e) => void handleConfigXmlUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>{configXmlName ? 'Replace' : 'Attach XML'}</span>
              </button>
            </div>
            {configXmlName ? (
              <div className="flex items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 text-[11px] border border-slate-200">
                <span className="truncate font-mono text-emerald-800">{configXmlName}</span>
                <button
                  type="button"
                  aria-label="Remove attached config.xml"
                  onClick={() => {
                    onChangeConfigXml('', '');
                    onChangeConfig({ ...config, embedConfigXml: false });
                  }}
                  className="text-slate-400 hover:text-red-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Kept in memory only for this session and staged securely per build.
              </p>
            )}
          </div>

          {/* Execution Mode Toggle + Primary Action */}
          <div className="space-y-2.5 border-t border-slate-200 pt-4">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Build execution mode">
              <button
                type="button"
                aria-pressed={runMode === 'full'}
                onClick={() => setRunMode('full')}
                className={segmentedBtn(runMode === 'full')}
              >
                Full Offline Compile
              </button>
              <button
                type="button"
                aria-pressed={runMode === 'dry-run'}
                onClick={() => setRunMode('dry-run')}
                className={segmentedBtn(runMode === 'dry-run')}
              >
                Dry-Run (Plan Check)
              </button>
            </div>

            <button
              type="button"
              disabled={!canStart}
              onClick={() => void startBuild(isDryRun)}
              title={
                !isDryRun && !health?.readyToBuild
                  ? 'Missing ISO/memstick tools on this host — run inside the Docker image'
                  : !isDryRun && config.installerSourceMode === 'local' && !hasSelectedIsoOnDisk
                  ? 'Mount your Netgate Installer ISO in ./input-isos or switch to Auto-Download URL'
                  : isDryRun
                  ? 'Verify the exact build plan without downloading or compiling'
                  : 'Compile full offline ISO/memstick inside Docker'
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              {isDryRun ? (
                <>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>Run Dry-Run Plan Check</span>
                </>
              ) : (
                <>
                  <Container className="h-4 w-4" aria-hidden="true" />
                  <span>Start Full Offline Compile</span>
                </>
              )}
            </button>

            {!isDryRun && health && !health.readyToBuild && (
              <p className="text-[11px] text-slate-600">
                Host preview is missing <code className="font-mono text-slate-800">{health.missingTools.join(', ')}</code>.
                Switch to <button type="button" onClick={() => setRunMode('dry-run')} className="font-medium text-sky-700 underline">Dry-Run</button> to test here, or run{' '}
                <code className="font-mono text-slate-800">docker compose up -d --build</code> locally to compile full media.
              </p>
            )}
          </div>

          {actionError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {actionError}
            </p>
          )}
          {healthError && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {healthError}
            </p>
          )}
        </section>

        {/* Right: Live Log Stream + Outputs + Mounts/Toolchain */}
        <div className="min-w-0 lg:col-span-7 space-y-5">
          {/* Live Build Log */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate font-mono text-xs font-medium text-slate-200">
                  {activeBuild
                    ? `build-${activeBuild.id.slice(0, 8)} · ${activeBuild.config.version} (${activeBuild.dryRun ? 'dry-run' : 'full'})`
                    : 'Live Build Log'}
                </span>
                {activeBuild && (
                  <span
                    className={`font-mono text-[11px] uppercase ${
                      activeBuild.status === 'completed'
                        ? 'text-emerald-400'
                        : activeBuild.status === 'failed'
                        ? 'text-rose-400'
                        : activeBuild.status === 'cancelled'
                        ? 'text-amber-300'
                        : 'text-sky-300'
                    }`}
                  >
                    {activeBuild.status}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {activeBuild && activeBuild.status === 'running' && (
                  <button
                    type="button"
                    onClick={() => void cancelBuild(activeBuild.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-slate-800"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>Cancel Build</span>
                  </button>
                )}
              </div>
            </div>

            <pre
              ref={logEndRef}
              className="code-scroll h-[340px] overflow-auto p-4 font-mono text-xs leading-5 text-slate-200"
            >
              {activeBuild
                ? activeBuild.logs.join('\n')
                : 'Configure your release, console mode, and source on the left, then start a Full Offline Compile (inside Docker) or a Dry-Run plan check.'}
            </pre>

            {activeBuild && activeBuild.outputs.length > 0 && (
              <div className="border-t border-slate-800 bg-slate-950/90 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-slate-300">Compiled Media Ready</p>
                  <button
                    type="button"
                    onClick={onOpenArtifacts}
                    className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    View all in Artifacts →
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeBuild.outputs.map((file) => (
                    <a
                      key={file.name}
                      href={`/api/builds/${activeBuild.id}/download/${encodeURIComponent(file.name)}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-emerald-300 hover:border-sky-500 hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{file.name}</span>
                      <span className="text-slate-400">({formatBytes(file.sizeBytes)})</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {builds.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto border-t border-slate-800 bg-slate-950 px-4 py-2">
                <span className="self-center text-[10px] uppercase tracking-wider text-slate-500 mr-1">
                  History:
                </span>
                {builds.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => setActiveBuildId(job.id)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] whitespace-nowrap ${
                      job.id === activeBuildId
                        ? 'bg-sky-700 text-white'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {job.id.slice(0, 8)} · {job.config.version.split('-')[0]} ·{' '}
                    {job.dryRun ? 'dry' : 'full'} · {job.status}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Persistent Volume Mounts & Toolchain Matrix */}
          {health && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                  <HardDrive className="h-4 w-4 text-sky-700" aria-hidden="true" />
                  <span>Container Volumes &amp; Build Toolchain</span>
                </h3>
                <span className="text-[11px] text-slate-500">
                  {health.inDocker ? 'Running inside Docker' : 'Host / preview environment'}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Input ISOs (ro)</dt>
                  <dd className="mt-0.5 truncate font-mono text-slate-800" title={health.inputDir}>
                    {health.inputDir}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Repo Cache</dt>
                  <dd className="mt-0.5 truncate font-mono text-slate-800" title={health.cacheDir}>
                    {health.cacheDir}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Output Media</dt>
                  <dd className="mt-0.5 truncate font-mono text-slate-800" title={health.outputDir}>
                    {health.outputDir}
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5 text-xs">
                {health.tools.map((tool) => (
                  <div
                    key={tool.name}
                    title={tool.requiredFor}
                    className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                  >
                    <span className="truncate font-mono text-[11px] text-slate-800">{tool.name}</span>
                    {tool.available ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-label="Available" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Missing" />
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Docker Deployment Files */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveFileTab('dockerfile')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                activeFileTab === 'dockerfile'
                  ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Dockerfile
            </button>
            <button
              type="button"
              onClick={() => setActiveFileTab('compose')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                activeFileTab === 'compose'
                  ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              docker-compose.yml
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  activeFileTab,
                  activeFileTab === 'dockerfile' ? DOCKERFILE_TEXT : DOCKER_COMPOSE_TEXT
                )
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copiedId === activeFileTab ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                const name = activeFileTab === 'dockerfile' ? 'Dockerfile' : 'docker-compose.yml';
                const text = activeFileTab === 'dockerfile' ? DOCKERFILE_TEXT : DOCKER_COMPOSE_TEXT;
                downloadTextFile(name, text, 'text/plain;charset=utf-8');
                onNotify(`Downloaded ${name}`);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save File</span>
            </button>
          </div>
        </div>

        <pre className="code-scroll max-h-[300px] overflow-auto bg-slate-900 p-4 font-mono text-xs leading-5 text-slate-100">
          <code>{activeFileTab === 'dockerfile' ? DOCKERFILE_TEXT : DOCKER_COMPOSE_TEXT}</code>
        </pre>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <pre className="overflow-x-auto font-mono text-xs text-slate-800">
            <code>{DOCKER_QUICKSTART_CMD}</code>
          </pre>
          <button
            type="button"
            onClick={() => void handleCopy('quickstart', DOCKER_QUICKSTART_CMD)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-100"
          >
            {copiedId === 'quickstart' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Quickstart</span>
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}
