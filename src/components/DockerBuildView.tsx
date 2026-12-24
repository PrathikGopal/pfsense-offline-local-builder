import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Container,
  Download,
  FileCode2,
  HardDrive,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  COM_PORT_LABELS,
  getInstallerCandidateFilenames,
  getInstallerSpecForVersion,
  INSTALLER_FILENAMES,
} from '../data/catalog';
import type {
  BaudRate,
  BuildConfig,
  BuildHealthResponse,
  BuildJob,
  ComPort,
  ConsoleMode,
  InstallerDownloadJob,
  InstallerSourceMode,
  MediaFormat,
  PfSenseVersion,
  PrimaryConsole,
} from '../types/builder';

interface DockerBuildViewProps {
  config: BuildConfig;
  errorCount: number;
  configXmlContent: string;
  configXmlName: string;
  onChangeConfig: (next: BuildConfig) => void;
  onChangeConfigXml: (content: string, name: string) => void;
  onDownloadScript: () => void;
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
  const [downloadJobs, setDownloadJobs] = useState<InstallerDownloadJob[]>([]);
  const [downloadSubmitting, setDownloadSubmitting] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deleteFilesOnClear, setDeleteFilesOnClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);

  const logEndRef = useRef<HTMLPreElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastSeenInstallersRef = useRef<Set<string>>(new Set());
  const selectedIsoRef = useRef<string>(selectedIso);

  useEffect(() => {
    selectedIsoRef.current = selectedIso;
  }, [selectedIso]);

  useEffect(() => {
    const candidates = getInstallerCandidateFilenames(config.installerVersion);
    const matching = health?.installers.find((i) => candidates.includes(i.name));
    if (matching) {
      setSelectedIso(matching.name);
      return;
    }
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
      const [hRes, bRes, dRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/builds'),
        fetch('/api/installers/downloads'),
      ]);
      if (!hRes.ok) throw new Error(`Health check returned ${hRes.status}`);
      const hData = (await hRes.json()) as BuildHealthResponse;
      setHealth(hData);
      lastSeenInstallersRef.current = new Set(hData.installers.map((i) => i.name));
      const candidates = getInstallerCandidateFilenames(config.installerVersion);
      const matched = hData.installers.find((i) => candidates.includes(i.name));
      if (matched) {
        setSelectedIso(matched.name);
      }
      if (bRes.ok) {
        const bData = (await bRes.json()) as { builds: BuildJob[] };
        setBuilds(bData.builds);
        setActiveBuildId((prev) => prev ?? (bData.builds[0]?.id ?? null));
      }
      if (dRes.ok) {
        const dData = (await dRes.json()) as { downloads: InstallerDownloadJob[] };
        setDownloadJobs(dData.downloads);
      }
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach builder backend.');
    } finally {
      setHealthLoading(false);
    }
  }, [config.installerVersion]);

  useEffect(() => {
    void loadHealthAndBuilds();
  }, [loadHealthAndBuilds]);

  // Auto-refresh mounted installers every 4s so newly dropped .iso/.img/.gz files appear automatically
  useEffect(() => {
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/installers');
        if (!res.ok) return;
        const data = (await res.json()) as {
          installers: BuildHealthResponse['installers'];
        };
        if (!Array.isArray(data.installers)) return;

        const prevNames = lastSeenInstallersRef.current;
        const nextNames = new Set(data.installers.map((i) => i.name));
        const changed =
          nextNames.size !== prevNames.size ||
          [...nextNames].some((name) => !prevNames.has(name));

        if (!changed) return;

        const newlyAdded = data.installers.filter((i) => !prevNames.has(i.name));
        lastSeenInstallersRef.current = nextNames;
        setHealth((prev) => (prev ? { ...prev, installers: data.installers } : prev));

        const candidates = getInstallerCandidateFilenames(config.installerVersion);
        const matchingNew = newlyAdded.find((i) => candidates.includes(i.name));
        const matchingAny = data.installers.find((i) => candidates.includes(i.name));

        if (matchingNew) {
          setSelectedIso(matchingNew.name);
          setActionError(null);
          onNotify(
            `Detected ${matchingNew.name} in ${
              matchingNew.source === 'cache' ? 'repo-cache/installers' : './input-isos'
            }`
          );
        } else if (matchingAny && !nextNames.has(selectedIsoRef.current)) {
          setSelectedIso(matchingAny.name);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [config.installerVersion, onNotify]);

  const activeDownloadForRelease = downloadJobs.find(
    (d) => d.version === config.version || d.url === config.installerDownloadUrl
  ) ?? null;

  const isAnyDownloadActive = downloadJobs.some(
    (d) =>
      d.status === 'queued' ||
      d.status === 'downloading' ||
      d.status === 'decompressing' ||
      d.status === 'verifying'
  );

  // Poll active installer downloads and refresh host installers once complete
  useEffect(() => {
    if (!isAnyDownloadActive) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/installers/downloads');
        if (!res.ok) return;
        const data = (await res.json()) as { downloads: InstallerDownloadJob[] };
        const prevActiveIds = new Set(
          downloadJobs
            .filter(
              (d) =>
                d.status === 'queued' ||
                d.status === 'downloading' ||
                d.status === 'decompressing' ||
                d.status === 'verifying'
            )
            .map((d) => d.id)
        );
        setDownloadJobs(data.downloads);
        const justCompleted = data.downloads.some(
          (d) => prevActiveIds.has(d.id) && d.status === 'completed'
        );
        if (justCompleted) {
          const hRes = await fetch('/api/health');
          if (hRes.ok) {
            setHealth((await hRes.json()) as BuildHealthResponse);
          }
          onNotify('Official Netgate Installer downloaded and cached');
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [isAnyDownloadActive, downloadJobs, onNotify]);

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
    const spec = getInstallerSpecForVersion(version);
    const shortVer = version.split('-')[0].replace(/\./g, '');
    setDownloadError(null);
    onChangeConfig({
      ...config,
      version,
      installerVersion: spec.installerVersion,
      installerPath: `./${spec.filename}`,
      installerDownloadUrl: spec.downloadUrl,
      volumeLabel: `PFSENSE_OFFLINE_${shortVer}`,
    });
  };

  const startInstallerDownload = async () => {
    setDownloadError(null);
    setDownloadSubmitting(true);
    try {
      const res = await fetch('/api/installers/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: config.version,
          installerVersion: config.installerVersion,
          url: config.installerDownloadUrl.trim(),
          sha256: config.installerSha256.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDownloadError(data.error || `Download request failed (${res.status}).`);
        return;
      }
      const created = data as InstallerDownloadJob;
      setDownloadJobs((prev) => [created, ...prev.filter((j) => j.id !== created.id)]);
      onNotify(`Downloading ${created.filename} from Netgate mirror`);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to start installer download.');
    } finally {
      setDownloadSubmitting(false);
    }
  };

  const cancelInstallerDownload = async (id: string) => {
    try {
      const res = await fetch(`/api/installers/downloads/${id}/cancel`, { method: 'POST' });
      if (!res.ok) return;
      const updated = (await res.json()) as InstallerDownloadJob;
      setDownloadJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      onNotify('Installer download cancelled');
    } catch {
      // Ignore cancel errors
    }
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
    if (errorCount > 0) {
      setActionError('Resolve the configuration validation error(s) before starting.');
      return;
    }
    setSubmitting(true);
    try {
      // Live pre-flight check against current files & build tools right before starting
      const hRes = await fetch('/api/health');
      if (!hRes.ok) {
        setActionError(`Pre-flight check failed: backend returned HTTP ${hRes.status}.`);
        return;
      }
      const latestHealth = (await hRes.json()) as BuildHealthResponse;
      setHealth(latestHealth);
      lastSeenInstallersRef.current = new Set(latestHealth.installers.map((i) => i.name));

      const candidates = getInstallerCandidateFilenames(config.installerVersion);
      const exactSelected = latestHealth.installers.find((i) => i.name === selectedIso);
      const matchedReleaseFile = latestHealth.installers.find((i) => candidates.includes(i.name));
      const resolvedInstallerFile = exactSelected?.name ?? matchedReleaseFile?.name ?? selectedIso;

      if (matchedReleaseFile && !exactSelected) {
        setSelectedIso(matchedReleaseFile.name);
      }

      if (!dryRun) {
        if (!latestHealth.readyToBuild) {
          setActionError(
            `Pre-flight check failed: missing build tools (${latestHealth.missingTools.join(', ')}). ` +
              `Run inside Docker (docker compose up -d --build) to compile full media, or switch to Dry-Run to verify the plan here.`
          );
          return;
        }
        if (config.installerSourceMode === 'local' && !exactSelected && !matchedReleaseFile) {
          const accepted = candidates.join(', ');
          const found = latestHealth.installers.length
            ? ` Found on disk: ${latestHealth.installers.map((i) => i.name).join(', ')}.`
            : ' No .iso, .iso.gz, .img, or .img.gz files were found yet.';
          setActionError(
            `Pre-flight check failed: required installer image not found in ./input-isos or repo-cache/installers.${found} ` +
              `Expected one of: ${accepted}.`
          );
          return;
        }
      }

      const res = await fetch('/api/builds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config,
          installerFile: resolvedInstallerFile,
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

  const deleteSingleBuild = async (id: string, deleteFiles: boolean) => {
    setActionError(null);
    setDeletingHistory(true);
    try {
      const res = await fetch(
        `/api/builds/${id}?deleteFiles=${deleteFiles ? 'true' : 'false'}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || `Failed to delete build (${res.status}).`);
        return;
      }
      const nextBuilds = builds.filter((j) => j.id !== id);
      setBuilds(nextBuilds);
      setActiveBuildId((curr) => (curr === id ? (nextBuilds[0]?.id ?? null) : curr));
      setConfirmDeleteId(null);
      onNotify(
        data.deletedFolder
          ? 'Removed build entry and deleted output folder'
          : 'Removed build entry from history'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete build entry.');
    } finally {
      setDeletingHistory(false);
    }
  };

  const clearBuildHistory = async (deleteFiles: boolean) => {
    setActionError(null);
    setDeletingHistory(true);
    try {
      const res = await fetch(
        `/api/builds?deleteFiles=${deleteFiles ? 'true' : 'false'}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || `Failed to clear history (${res.status}).`);
        return;
      }
      const remaining = Array.isArray(data.builds) ? (data.builds as BuildJob[]) : [];
      setBuilds(remaining);
      setActiveBuildId((curr) =>
        curr && remaining.some((j) => j.id === curr) ? curr : (remaining[0]?.id ?? null)
      );
      setConfirmClearAll(false);
      setDeleteFilesOnClear(false);
      setConfirmDeleteId(null);
      const removedCount = Number(data.removedCount ?? 0);
      const deletedFolders = Number(data.deletedFolders ?? 0);
      const keptRunningCount = Number(data.keptRunningCount ?? 0);
      const parts = [`Cleared ${removedCount} build entr${removedCount === 1 ? 'y' : 'ies'}`];
      if (deletedFolders > 0) {
        parts.push(`deleted ${deletedFolders} output folder${deletedFolders === 1 ? '' : 's'}`);
      }
      if (keptRunningCount > 0) {
        parts.push(`kept ${keptRunningCount} active`);
      }
      onNotify(parts.join(' · '));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to clear build history.');
    } finally {
      setDeletingHistory(false);
    }
  };

  const releaseCandidates = getInstallerCandidateFilenames(config.installerVersion);
  const isoChoices = [
    ...new Set([
      ...(health?.installers.map((i) => i.name) ?? []),
      ...releaseCandidates,
      ...getInstallerCandidateFilenames('v1.2-RELEASE'),
      ...getInstallerCandidateFilenames('26.10-BETA'),
    ]),
  ];

  const selectedReleaseSpec = getInstallerSpecForVersion(config.version);
  const matchingOnDisk = health?.installers.find((i) => releaseCandidates.includes(i.name));
  const isDryRun = runMode === 'dry-run';

  const segmentedBtn = (active: boolean) =>
    `flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap truncate transition-colors focus-visible:outline-2 focus-visible:outline-pf-picton ${
      active
        ? 'bg-pf-blumine text-white ring-1 ring-pf-picton/50'
        : 'text-[#a8c2da] hover:text-white'
    }`;

  return (
    <div id="docker-runner" className="space-y-6">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-pf-blumine/70 bg-gradient-to-r from-[#0e273b] via-[#133d61] to-[#081320] p-5 sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Fully offline install Builder
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#c7dcef]">
            Compile full offline ISO and USB memstick media for{' '}
            <strong className="font-semibold text-pf-picton">pfSense CE 2.9.2-RELEASE</strong> and{' '}
            <strong className="font-semibold text-pf-picton">pfSense 26.10-BETA (pkgbase)</strong>{' '}
            directly inside this container using mounted local volumes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onDownloadScript}
            disabled={errorCount > 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-pf-border bg-[#07111d] px-3 py-2 text-xs font-medium text-slate-100 whitespace-nowrap transition-colors hover:border-pf-picton/60 hover:bg-pf-elephant disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
            <span>Download Script</span>
          </button>
          <button
            type="button"
            onClick={() => void loadHealthAndBuilds()}
            disabled={healthLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-pf-border bg-[#07111d] px-3 py-2 text-xs font-medium text-slate-100 whitespace-nowrap transition-colors hover:border-pf-picton/60 hover:bg-pf-elephant"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-pf-picton ${healthLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Host</span>
          </button>
        </div>
      </div>

      {/* Main workspace: Controls (left) + Live Console & Artifacts (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Primary Docker Build Controls */}
        <section className="min-w-0 lg:col-span-5 rounded-xl border border-pf-border bg-pf-surface p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-pf-border/60 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">Build Options</h2>
              <p className="mt-0.5 text-xs text-pf-muted">
                Runs directly inside Docker.
              </p>
            </div>
            <Container className="h-5 w-5 shrink-0 text-pf-picton" aria-hidden="true" />
          </div>

          {/* Target Release */}
          <div>
            <label htmlFor="docker-release-select" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Target Release
            </label>
            <select
              id="docker-release-select"
              value={config.version}
              onChange={(e) => handleVersionChange(e.target.value as PfSenseVersion)}
              className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 text-xs font-medium text-white hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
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
            <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Installer Source</span>
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Docker installer source mode">
              {([
                { id: 'local', label: 'Local ISO / IMG' },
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
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="docker-iso-select" className="block text-xs font-medium text-[#d4e5f5]">
                  Source Netgate Installer (.iso / .img / .gz)
                </label>
                <span className="text-[11px] text-pf-muted">Auto-checks every 4s</span>
              </div>
              <select
                id="docker-iso-select"
                value={selectedIso}
                onChange={(e) => setSelectedIso(e.target.value)}
                className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 font-mono text-xs text-white hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
              >
                {isoChoices.map((name) => {
                  const found = health?.installers.find((i) => i.name === name);
                  const suffix = found
                    ? found.source === 'cache'
                      ? `(in cache · ${formatBytes(found.sizeBytes)})`
                      : `(in ./input-isos · ${formatBytes(found.sizeBytes)})`
                    : '(not found yet)';
                  return (
                    <option key={name} value={name}>
                      {name} {suffix}
                    </option>
                  );
                })}
              </select>
              {matchingOnDisk ? (
                <p className="text-[11px] text-emerald-300">
                  Detected <code className="font-mono">{matchingOnDisk.name}</code> ({formatBytes(matchingOnDisk.sizeBytes)}) in{' '}
                  <code className="font-mono">
                    {matchingOnDisk.source === 'cache' ? 'repo-cache/installers' : './input-isos'}
                  </code>.
                </p>
              ) : (
                <p className="text-[11px] text-pf-muted">
                  Place <code className="font-mono text-white">netgate-installer-{config.installerVersion === '26.10-BETA' ? '26.10-BETA' : 'v1.2-RELEASE'}-amd64.iso</code>,{' '}
                  <code className="font-mono text-white">.img</code>, or <code className="font-mono text-white">.gz</code> in{' '}
                  <code className="font-mono text-pf-picton">./input-isos</code>.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="docker-installer-url" className="block text-xs font-medium text-[#d4e5f5]">
                    Auto-Download URL (.iso / .img / .gz)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        ...config,
                        installerVersion: selectedReleaseSpec.installerVersion,
                        installerPath: `./${selectedReleaseSpec.filename}`,
                        installerDownloadUrl: selectedReleaseSpec.downloadUrl,
                      })
                    }
                    className="text-[11px] font-medium text-pf-picton hover:text-white whitespace-nowrap"
                  >
                    Use release default
                  </button>
                </div>
                <input
                  id="docker-installer-url"
                  type="url"
                  value={config.installerDownloadUrl}
                  onChange={(e) => onChangeConfig({ ...config, installerDownloadUrl: e.target.value })}
                  placeholder={selectedReleaseSpec.downloadUrl}
                  className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
                />
                <p className="mt-1 text-[11px] leading-snug text-pf-muted">
                  If the mirror rejects direct download or requires free checkout from{' '}
                  <span className="font-mono text-[#d4e5f5]">shop.netgate.com/products/netgate-installer</span>,
                  place the downloaded file in <code className="font-mono text-[#d4e5f5]">./input-isos</code> and switch to Local ISO / IMG.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pf-border/80 bg-[#07111d] px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[11px] text-white" title={matchingOnDisk?.name ?? selectedReleaseSpec.filename}>
                    {matchingOnDisk?.name ?? selectedReleaseSpec.filename}
                  </p>
                  <p className="text-[11px] text-pf-muted">
                    {matchingOnDisk
                      ? `Detected locally (${formatBytes(matchingOnDisk.sizeBytes)}, ${
                          matchingOnDisk.source === 'input' ? './input-isos' : 'repo-cache/installers'
                        }) — will be reused`
                      : `Saves to repo-cache/installers for ${config.version}`}
                  </p>
                </div>

                {activeDownloadForRelease &&
                (activeDownloadForRelease.status === 'queued' ||
                  activeDownloadForRelease.status === 'downloading' ||
                  activeDownloadForRelease.status === 'decompressing' ||
                  activeDownloadForRelease.status === 'verifying') ? (
                  <button
                    type="button"
                    onClick={() => void cancelInstallerDownload(activeDownloadForRelease.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-700/70 bg-rose-950/60 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-900/60 whitespace-nowrap"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={downloadSubmitting}
                    onClick={() => void startInstallerDownload()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-pf-blumine px-2.5 py-1.5 text-[11px] font-medium text-white ring-1 ring-pf-picton/45 transition-colors hover:bg-pf-blumine-hover disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                  >
                    <Download className="h-3 w-3 text-pf-picton" aria-hidden="true" />
                    <span>{matchingOnDisk ? 'Re-Download' : 'Download Installer Now'}</span>
                  </button>
                )}
              </div>

              {activeDownloadForRelease && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] space-y-1.5 ${
                    activeDownloadForRelease.status === 'failed'
                      ? 'border-rose-700/70 bg-rose-950/50 text-rose-200'
                      : activeDownloadForRelease.status === 'completed'
                      ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-200'
                      : activeDownloadForRelease.status === 'cancelled'
                      ? 'border-amber-700/60 bg-amber-950/40 text-amber-200'
                      : 'border-pf-border bg-[#07111d] text-[#d4e5f5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono uppercase text-[10px]">
                      {activeDownloadForRelease.status}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatBytes(activeDownloadForRelease.bytesDownloaded)}
                      {activeDownloadForRelease.totalBytes
                        ? ` / ${formatBytes(activeDownloadForRelease.totalBytes)}`
                        : ''}
                      {activeDownloadForRelease.percent !== null
                        ? ` (${activeDownloadForRelease.percent}%)`
                        : ''}
                    </span>
                  </div>
                  {(activeDownloadForRelease.status === 'downloading' ||
                    activeDownloadForRelease.status === 'decompressing' ||
                    activeDownloadForRelease.status === 'verifying') && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-pf-recessed">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1e5585] to-[#62beef] transition-all"
                        style={{
                          width: `${
                            activeDownloadForRelease.percent !== null
                              ? activeDownloadForRelease.percent
                              : activeDownloadForRelease.status === 'downloading'
                              ? 18
                              : 95
                          }%`,
                        }}
                      />
                    </div>
                  )}
                  {activeDownloadForRelease.sha256 && (
                    <p className="truncate font-mono text-[10px] text-emerald-300" title={activeDownloadForRelease.sha256}>
                      SHA256: {activeDownloadForRelease.sha256}
                    </p>
                  )}
                  {activeDownloadForRelease.error && (
                    <p className="leading-relaxed break-words">{activeDownloadForRelease.error}</p>
                  )}
                </div>
              )}

              {downloadError && (
                <p role="alert" className="rounded-lg border border-rose-700/70 bg-rose-950/60 px-3 py-2 text-[11px] text-rose-200">
                  {downloadError}
                </p>
              )}
            </div>
          )}

          {/* Optional SHA256 */}
          <div>
            <label htmlFor="docker-sha256" className="block text-xs font-medium text-[#d4e5f5] mb-1.5">
              Source ISO SHA256 Pin (Optional)
            </label>
            <input
              id="docker-sha256"
              type="text"
              value={config.installerSha256}
              onChange={(e) => onChangeConfig({ ...config, installerSha256: e.target.value })}
              placeholder="64 hex chars to verify checksum"
              className="w-full rounded-lg border border-pf-border bg-pf-recessed px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 hover:border-[#2e6395] focus-visible:outline-2 focus-visible:outline-pf-picton"
            />
          </div>

          {/* Media Format & Console */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Media Format</span>
              <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Media format">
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
              <span className="block text-xs font-medium text-[#d4e5f5] mb-1.5">Console Mode</span>
              <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Console mode">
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
                <label htmlFor="docker-baud" className="block text-xs font-medium text-[#d4e5f5] mb-1">
                  Baud Rate
                </label>
                <select
                  id="docker-baud"
                  value={config.baudRate}
                  onChange={(e) => onChangeConfig({ ...config, baudRate: e.target.value as BaudRate })}
                  className="w-full rounded-lg border border-pf-border bg-pf-recessed px-2.5 py-1.5 font-mono text-xs text-white focus-visible:outline-2 focus-visible:outline-pf-picton"
                >
                  {BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="docker-com" className="block text-xs font-medium text-[#d4e5f5] mb-1">
                  COM Port
                </label>
                <select
                  id="docker-com"
                  value={config.comPort}
                  onChange={(e) => onChangeConfig({ ...config, comPort: e.target.value as ComPort })}
                  className="w-full rounded-lg border border-pf-border bg-pf-recessed px-2.5 py-1.5 font-mono text-xs text-white focus-visible:outline-2 focus-visible:outline-pf-picton"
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
              <span className="font-medium text-[#d4e5f5]">Primary Dual Console</span>
              <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-0.5">
                {(['serial', 'vga'] as PrimaryConsole[]).map((prim) => (
                  <button
                    key={prim}
                    type="button"
                    aria-pressed={config.primaryConsole === prim}
                    onClick={() => onChangeConfig({ ...config, primaryConsole: prim })}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      config.primaryConsole === prim
                        ? 'bg-pf-blumine text-white ring-1 ring-pf-picton/50'
                        : 'text-[#a8c2da] hover:text-white'
                    }`}
                  >
                    {prim === 'serial' ? 'Serial First' : 'VGA First'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Checkboxes: persist console + full mirror */}
          <div className="space-y-2 border-t border-pf-border/50 pt-3">
            <label className="flex items-start gap-2 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.persistConsoleOnTarget}
                onChange={(e) =>
                  onChangeConfig({ ...config, persistConsoleOnTarget: e.target.checked })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>
                Persist console to target <code className="font-mono text-[11px] text-pf-picton">/boot/loader.conf.local</code> &amp;{' '}
                <code className="font-mono text-[11px] text-pf-picton">/etc/ttys</code>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-[#d4e5f5] cursor-pointer">
              <input
                type="checkbox"
                checked={config.fullRepoMirror}
                onChange={(e) => onChangeConfig({ ...config, fullRepoMirror: e.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 rounded border-pf-border bg-pf-recessed accent-pf-picton"
              />
              <span>Mirror full official pkg/pkgbase repo into cache (~1.3–1.8 GB)</span>
            </label>
          </div>

          {/* Optional config.xml embedding */}
          <div className="rounded-lg border border-pf-border bg-[#07111d] px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                <FileCode2 className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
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
                className="inline-flex items-center gap-1 rounded-md border border-pf-border bg-pf-elephant px-2 py-1 text-[11px] font-medium text-white hover:border-pf-picton/60 hover:bg-pf-blumine"
              >
                <Upload className="h-3 w-3 text-pf-picton" aria-hidden="true" />
                <span>{configXmlName ? 'Replace' : 'Attach XML'}</span>
              </button>
            </div>
            {configXmlName ? (
              <div className="flex items-center justify-between gap-2 rounded border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1.5 text-[11px]">
                <span className="truncate font-mono text-emerald-300">{configXmlName}</span>
                <button
                  type="button"
                  aria-label="Remove attached config.xml"
                  onClick={() => {
                    onChangeConfigXml('', '');
                    onChangeConfig({ ...config, embedConfigXml: false });
                  }}
                  className="text-slate-400 hover:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-pf-muted">
                Kept in memory only for this session and staged securely per build.
              </p>
            )}
          </div>

          {/* Execution Mode Toggle + Primary Action */}
          <div className="space-y-2.5 border-t border-pf-border/60 pt-4">
            <div className="flex gap-1 rounded-lg border border-pf-border/70 bg-pf-recessed p-1" role="group" aria-label="Build execution mode">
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
              disabled={submitting}
              onClick={() => void startBuild(isDryRun)}
              title={
                isDryRun
                  ? 'Verify the exact build plan without downloading or compiling'
                  : 'Run pre-flight checks for the installer image and build tools, then compile full offline media'
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#1e5585] to-[#267ec2] px-4 py-2.5 text-sm font-medium text-white ring-1 ring-pf-picton/45 transition-colors hover:from-[#2669a3] hover:to-[#3393db] disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#132234] disabled:text-slate-400 disabled:ring-[#223952]"
            >
              {submitting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin text-pf-picton" aria-hidden="true" />
                  <span>Checking &amp; Starting…</span>
                </>
              ) : isDryRun ? (
                <>
                  <Play className="h-4 w-4 text-pf-picton" aria-hidden="true" />
                  <span>Run Dry-Run Plan Check</span>
                </>
              ) : (
                <>
                  <Container className="h-4 w-4 text-pf-picton" aria-hidden="true" />
                  <span>Start Full Offline Compile</span>
                </>
              )}
            </button>

            {!isDryRun && health && !health.readyToBuild && (
              <p className="text-[11px] text-pf-muted">
                Host preview is missing <code className="font-mono text-white">{health.missingTools.join(', ')}</code>.
                Switch to{' '}
                <button
                  type="button"
                  onClick={() => setRunMode('dry-run')}
                  className="font-medium text-pf-picton underline hover:text-white"
                >
                  Dry-Run
                </button>{' '}
                to test here, or run{' '}
                <code className="font-mono text-white">docker compose up -d --build</code> locally to compile full media.
              </p>
            )}
          </div>

          {actionError && (
            <p role="alert" className="rounded-lg border border-rose-700/70 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {actionError}
            </p>
          )}
          {healthError && (
            <p role="alert" className="rounded-lg border border-amber-700/70 bg-amber-950/60 px-3 py-2 text-xs text-amber-200">
              {healthError}
            </p>
          )}
        </section>

        {/* Right: Live Log Stream + Outputs + Mounts/Toolchain */}
        <div className="min-w-0 lg:col-span-7 space-y-5">
          {/* Live Build Log */}
          <section className="overflow-hidden rounded-xl border border-pf-border bg-[#060d17] text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pf-border/70 bg-[#04080e] px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="truncate font-mono text-xs font-medium text-white"
                  title={activeBuild?.folderName || activeBuild?.id}
                >
                  {activeBuild
                    ? `${activeBuild.folderName ?? `build-${activeBuild.id.slice(0, 8)}`} · ${activeBuild.config.version} (${activeBuild.dryRun ? 'dry-run' : 'full'})`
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
                        : 'text-pf-picton'
                    }`}
                  >
                    {activeBuild.status}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {activeBuild && activeBuild.status === 'running' && (
                  <button
                    type="button"
                    onClick={() => void cancelBuild(activeBuild.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-700/70 bg-rose-950/50 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-900/60"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>Cancel Build</span>
                  </button>
                )}
                {activeBuild &&
                  activeBuild.status !== 'running' &&
                  activeBuild.status !== 'queued' &&
                  (confirmDeleteId === activeBuild.id ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-rose-200">Delete:</span>
                      <button
                        type="button"
                        disabled={deletingHistory}
                        onClick={() => void deleteSingleBuild(activeBuild.id, false)}
                        className="rounded-md border border-pf-border bg-pf-elephant px-2 py-1 text-[11px] font-medium text-white hover:border-pf-picton/60 disabled:opacity-50 whitespace-nowrap"
                      >
                        Entry only
                      </button>
                      <button
                        type="button"
                        disabled={deletingHistory}
                        onClick={() => void deleteSingleBuild(activeBuild.id, true)}
                        className="rounded-md border border-rose-700/80 bg-rose-950/70 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-900/70 disabled:opacity-50 whitespace-nowrap"
                      >
                        + files
                      </button>
                      <button
                        type="button"
                        disabled={deletingHistory}
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md px-1.5 py-1 text-[11px] text-pf-muted hover:text-white disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label="Delete build entry"
                      title="Delete this build entry from history"
                      onClick={() => {
                        setConfirmClearAll(false);
                        setConfirmDeleteId(activeBuild.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-pf-border/80 bg-[#07111d] px-2 py-1 text-[11px] text-[#a8c2da] transition-colors hover:border-rose-700/70 hover:bg-rose-950/40 hover:text-rose-200"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                  ))}
              </div>
            </div>

            <pre
              ref={logEndRef}
              className="code-scroll h-[340px] overflow-auto p-4 font-mono text-xs leading-5 text-[#dce9f6]"
            >
              {activeBuild
                ? activeBuild.logs.join('\n')
                : 'Configure your release, console mode, and source on the left, then start a Full Offline Compile (inside Docker) or a Dry-Run plan check.'}
            </pre>

            {activeBuild && activeBuild.outputs.length > 0 && (
              <div className="border-t border-pf-border/70 bg-[#04080e] px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-white">Compiled Media Ready</p>
                    {activeBuild.folderName && (
                      <p className="truncate font-mono text-[10px] text-pf-muted" title={activeBuild.folderName}>
                        {activeBuild.folderName}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeBuild.outputs.map((file) => (
                    <a
                      key={file.name}
                      href={`/api/builds/${activeBuild.id}/download/${encodeURIComponent(file.name)}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-pf-border bg-pf-surface px-3 py-1.5 font-mono text-[11px] text-emerald-300 hover:border-pf-picton hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{file.name}</span>
                      <span className="text-pf-muted">({formatBytes(file.sizeBytes)})</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {builds.length > 0 && (() => {
              const runningCount = builds.filter(
                (j) => j.status === 'running' || j.status === 'queued'
              ).length;
              const deletableCount = builds.length - runningCount;
              return (
                <div className="border-t border-pf-border/70 bg-[#04080e]">
                  <div className="flex items-center gap-2 px-4 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                      <span className="shrink-0 text-[10px] uppercase tracking-wider text-pf-muted mr-1">
                        History:
                      </span>
                      {builds.map((job) => (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() => {
                            setActiveBuildId(job.id);
                            setConfirmDeleteId(null);
                          }}
                          title={job.folderName || job.id}
                          className={`rounded-md px-2.5 py-1 font-mono text-[11px] whitespace-nowrap transition-colors ${
                            job.id === activeBuildId
                              ? 'bg-pf-blumine text-white ring-1 ring-pf-picton/50'
                              : 'text-[#a8c2da] hover:bg-pf-elephant hover:text-white'
                          }`}
                        >
                          {job.id.slice(0, 8)} · {job.config.version.split('-')[0]} ·{' '}
                          {job.dryRun ? 'dry' : 'full'} · {job.status}
                        </button>
                      ))}
                    </div>
                    {deletableCount > 0 && (
                      <button
                        type="button"
                        disabled={deletingHistory}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setConfirmClearAll((prev) => !prev);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-pf-border/80 bg-[#07111d] px-2.5 py-1 text-[11px] font-medium text-[#a8c2da] whitespace-nowrap transition-colors hover:border-rose-700/70 hover:bg-rose-950/40 hover:text-rose-200 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>Clear History</span>
                      </button>
                    )}
                  </div>
                  {confirmClearAll && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-900/50 bg-rose-950/25 px-4 py-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-medium text-rose-100">
                          Clear {deletableCount} finished build{deletableCount === 1 ? '' : 's'}
                          {runningCount > 0 ? ` (${runningCount} active kept)` : ''}?
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-[#d4e5f5] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deleteFilesOnClear}
                            onChange={(e) => setDeleteFilesOnClear(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-pf-border bg-pf-recessed accent-rose-500"
                          />
                          <span>
                            Also delete build folders from{' '}
                            <code className="font-mono text-[10px] text-rose-200">./output-media</code>
                          </span>
                        </label>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingHistory}
                          onClick={() => void clearBuildHistory(deleteFilesOnClear)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-700/80 bg-rose-900/70 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-800/80 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>{deletingHistory ? 'Clearing…' : 'Delete History'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingHistory}
                          onClick={() => {
                            setConfirmClearAll(false);
                            setDeleteFilesOnClear(false);
                          }}
                          className="rounded-md border border-pf-border bg-[#07111d] px-2.5 py-1 text-[11px] text-[#a8c2da] hover:text-white disabled:opacity-50 whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* Persistent Volume Mounts & Toolchain Matrix */}
          {health && (
            <section className="rounded-xl border border-pf-border bg-pf-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-2 font-display text-sm font-bold text-white">
                  <HardDrive className="h-4 w-4 text-pf-picton" aria-hidden="true" />
                  <span>Container Volumes &amp; Build Toolchain</span>
                </h3>
                <span className="text-[11px] text-pf-muted">
                  {health.inDocker ? 'Running inside Docker' : 'Host / preview environment'}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
                <div className="rounded-lg border border-pf-border/70 bg-pf-elephant/60 px-3 py-2">
                  <dt className="text-pf-muted">Input ISOs (ro)</dt>
                  <dd className="mt-0.5 truncate font-mono text-white" title={health.inputDir}>
                    {health.inputDir}
                  </dd>
                </div>
                <div className="rounded-lg border border-pf-border/70 bg-pf-elephant/60 px-3 py-2">
                  <dt className="text-pf-muted">Repo Cache</dt>
                  <dd className="mt-0.5 truncate font-mono text-white" title={health.cacheDir}>
                    {health.cacheDir}
                  </dd>
                </div>
                <div className="rounded-lg border border-pf-border/70 bg-pf-elephant/60 px-3 py-2">
                  <dt className="text-pf-muted">Output Media</dt>
                  <dd className="mt-0.5 truncate font-mono text-white" title={health.outputDir}>
                    {health.outputDir}
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5 text-xs">
                {health.tools.map((tool) => (
                  <div
                    key={tool.name}
                    title={tool.requiredFor}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 ${
                      tool.available
                        ? 'border-emerald-700/50 bg-emerald-950/35'
                        : 'border-pf-border/60 bg-[#07111d]'
                    }`}
                  >
                    <span className="truncate font-mono text-[11px] text-slate-100">{tool.name}</span>
                    {tool.available ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-label="Available" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-label="Missing" />
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
