export type PfSenseVersion =
  | '2.9.2-RELEASE'
  | '26.10-BETA'
  | '2.8.1-RELEASE'
  | '2.8.0-RELEASE'
  | '2.7.2-RELEASE';
export type NetgateInstallerVersion = 'v1.2-RELEASE' | '26.10-BETA' | 'custom';
export type InstallerSourceMode = 'local' | 'download';
export type MediaFormat = 'iso' | 'memstick' | 'both';
export type ConsoleMode = 'vga' | 'serial' | 'both';
export type PrimaryConsole = 'serial' | 'vga';
export type BaudRate = '115200' | '57600' | '38400' | '19200' | '9600';
export type ComPort = '0x3f8' | '0x2f8' | '0x3e8' | '0x2e8';
export type HostOS = 'linux' | 'freebsd';
export type MirrorMode = 'srv' | 'custom';
export type SignatureMode = 'netgate-pubkey' | 'local-resign';
export type PatchStrategy = 'file-repo' | 'loopback-http';

export interface BuildConfig {
  version: PfSenseVersion;
  installerVersion: NetgateInstallerVersion;
  installerSourceMode: InstallerSourceMode;
  installerPath: string;
  installerDownloadUrl: string;
  installerSha256: string;
  mediaFormat: MediaFormat;
  consoleMode: ConsoleMode;
  primaryConsole: PrimaryConsole;
  baudRate: BaudRate;
  comPort: ComPort;
  hostOs: HostOS;
  mirrorMode: MirrorMode;
  customMirrorUrl: string;
  signatureMode: SignatureMode;
  patchStrategy: PatchStrategy;
  fullRepoMirror: boolean;
  includeBaseDebug: boolean;
  embedConfigXml: boolean;
  configXmlPath: string;
  volumeLabel: string;
  outputDir: string;
  cacheDir: string;
  memstickSizeMb: number;
  persistConsoleOnTarget: boolean;
  enableOnlineFallback: boolean;
  interactivePrompts: boolean;
  standaloneSingleFile: boolean;
}

export interface ReleaseSpec {
  id: PfSenseVersion;
  label: string;
  freebsdBase: string;
  repoSlug: string;
  coreRepoPath: string;
  mainRepoPath: string;
  defaultInstaller: Exclude<NetgateInstallerVersion, 'custom'>;
  estimatedInstallerMb: number;
  estimatedCoreMb: number;
  estimatedMainBaseMb: number;
  isLegacyFullIso: boolean;
  usesPkgBase?: boolean;
  notes: string;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  field: keyof BuildConfig | 'general';
  message: string;
  remediation?: string;
}

export interface SizeBreakdown {
  installerMb: number;
  coreRepoMb: number;
  mainBaseMb: number;
  filesystemOverheadMb: number;
  totalEstimatedMb: number;
  fitsCd700Mb: boolean;
  fitsDvd4700Mb: boolean;
  fitsUsb4000Mb: boolean;
  fitsUsb8000Mb: boolean;
}

export type ArtifactId =
  | 'build-offline-pfsense.sh'
  | 'resolve_pkg_deps.py'
  | 'loader.conf.local'
  | 'pfSense.conf'
  | 'offline-hook.sh'
  | 'verify-and-flash.md';

export interface GeneratedArtifact {
  id: ArtifactId;
  filename: string;
  title: string;
  language: 'bash' | 'python' | 'conf' | 'markdown';
  executable: boolean;
  description: string;
  content: string;
}

export interface BuildPreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  updatedAt: string;
  config: BuildConfig;
}

export interface HostToolStatus {
  name: string;
  available: boolean;
  requiredFor: string;
}

export interface BuildHealthResponse {
  ok: boolean;
  platform: string;
  inDocker: boolean;
  inputDir: string;
  cacheDir: string;
  outputDir: string;
  tools: HostToolStatus[];
  missingTools: string[];
  readyToBuild: boolean;
  installers: Array<{
    name: string;
    sizeBytes: number;
    modifiedAt: string;
    source?: 'input' | 'cache';
  }>;
}

export type InstallerDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'decompressing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface InstallerDownloadJob {
  id: string;
  version: PfSenseVersion;
  installerVersion: NetgateInstallerVersion;
  filename: string;
  url: string;
  status: InstallerDownloadStatus;
  bytesDownloaded: number;
  totalBytes: number | null;
  percent: number | null;
  sha256?: string;
  savedPath?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export type BuildJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface BuildJobOutputFile {
  name: string;
  sizeBytes: number;
  sha256?: string;
}

export interface BuildJob {
  id: string;
  folderName?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  status: BuildJobStatus;
  dryRun: boolean;
  exitCode?: number | null;
  error?: string;
  hasConfigXml?: boolean;
  config: BuildConfig;
  logs: string[];
  outputs: BuildJobOutputFile[];
}

export interface CompiledMediaArtifact {
  jobId: string;
  folderName?: string;
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
  downloadUrl: string;
  version?: PfSenseVersion;
  mediaFormat?: MediaFormat;
  consoleMode?: ConsoleMode;
  createdAt?: string;
}
