import express, { type Request, type Response } from 'express';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  DEFAULT_CONFIG,
  getInstallerCandidateFilenames,
  getInstallerSpecForVersion,
  INSTALLER_FILENAMES,
} from './src/data/catalog.ts';
import type {
  BaudRate,
  BuildConfig,
  BuildJob,
  BuildJobOutputFile,
  CompiledMediaArtifact,
  ComPort,
  ConsoleMode,
  HostToolStatus,
  InstallerDownloadJob,
  InstallerSourceMode,
  MediaFormat,
  MirrorMode,
  NetgateInstallerVersion,
  PatchStrategy,
  PfSenseVersion,
  PrimaryConsole,
  SignatureMode,
} from './src/types/builder.ts';
import { generateBuildScript } from './src/utils/generator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT =
  path.basename(__dirname) === 'dist-server' ? path.resolve(__dirname, '..') : __dirname;

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const INPUT_DIR = path.resolve(process.env.INPUT_DIR || path.join(APP_ROOT, 'input-isos'));
const CACHE_DIR = path.resolve(process.env.CACHE_DIR || path.join(APP_ROOT, 'repo-cache'));
const INSTALLER_CACHE_DIR = path.resolve(CACHE_DIR, 'installers');
const OUTPUT_DIR = path.resolve(process.env.OUTPUT_DIR || path.join(APP_ROOT, 'output-media'));
const JOBS_FILE = path.join(OUTPUT_DIR, '.jobs.json');

const MAX_JOBS = 25;
const MAX_DOWNLOAD_JOBS = 15;
const MAX_INSTALLER_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_DOWNLOAD_REDIRECTS = 5;
const MAX_LOG_LINES = 1500;
const MAX_CONFIG_XML_BYTES = 256 * 1024;

const REQUIRED_TOOLS: Array<{ name: string; requiredFor: string; core?: boolean }> = [
  { name: 'bash', requiredFor: 'Build script runner', core: true },
  { name: 'curl', requiredFor: 'Mirror package & ISO downloads', core: true },
  { name: 'wget', requiredFor: 'Fallback HTTP downloads' },
  { name: 'python3', requiredFor: 'Repo catalog resolver & SHA256 verifier', core: true },
  { name: 'xorriso', requiredFor: 'Hybrid BIOS + UEFI ISO authoring', core: true },
  { name: '7z', requiredFor: 'Installer ISO extraction fallback', core: true },
  { name: 'mmls', requiredFor: 'FreeBSD GPT/MBR partition detection for .img installers' },
  { name: 'tsk_recover', requiredFor: 'Unprivileged FreeBSD UFS2 extraction for .img installers' },
  { name: 'unsquashfs', requiredFor: 'SquashFS extraction fallback' },
  { name: 'sgdisk', requiredFor: 'GPT / memstick verification', core: true },
  { name: 'dig', requiredFor: 'Netgate DNS SRV mirror lookup', core: true },
  { name: 'sha256sum', requiredFor: 'Image & package checksums', core: true },
  { name: 'zstd', requiredFor: 'FreeBSD pkgbase catalog extraction', core: true },
  { name: 'gzip', requiredFor: 'Decompressing .iso.gz/.img.gz downloads' },
  { name: 'rsync', requiredFor: 'Offline repository payload sync' },
  { name: 'jq', requiredFor: 'JSON metadata inspection' },
  { name: 'mcopy', requiredFor: 'Optional FAT ESP memstick tweaks' },
];

const CORE_TOOL_NAMES = new Set(REQUIRED_TOOLS.filter((t) => t.core).map((t) => t.name));

const ALLOW_VERSIONS = new Set<PfSenseVersion>([
  '2.9.2-RELEASE',
  '26.10-BETA',
  '2.8.1-RELEASE',
  '2.8.0-RELEASE',
  '2.7.2-RELEASE',
]);
const ALLOW_INSTALLERS = new Set<NetgateInstallerVersion>([
  'v1.2-RELEASE',
  '26.10-BETA',
  'custom',
]);
const ALLOW_SOURCE_MODES = new Set<InstallerSourceMode>(['local', 'download']);
const ALLOW_MEDIA = new Set<MediaFormat>(['iso', 'memstick', 'both']);
const ALLOW_CONSOLE = new Set<ConsoleMode>(['vga', 'serial', 'both']);
const ALLOW_PRIMARY = new Set<PrimaryConsole>(['serial', 'vga']);
const ALLOW_BAUD = new Set<BaudRate>(['115200', '57600', '38400', '19200', '9600']);
const ALLOW_COM = new Set<ComPort>(['0x3f8', '0x2f8', '0x3e8', '0x2e8']);
const ALLOW_MIRROR = new Set<MirrorMode>(['srv', 'custom']);
const ALLOW_SIG = new Set<SignatureMode>(['netgate-pubkey', 'local-resign']);
const ALLOW_PATCH = new Set<PatchStrategy>(['file-repo', 'loopback-http']);
const VOLUME_LABEL_RE = /^[A-Z0-9_]{1,32}$/;
const SHA256_RE = /^[a-fA-F0-9]{64}$/;
const SAFE_JOB_ID_RE = /^[a-f0-9-]{8,64}$/;

const jobs = new Map<string, BuildJob>();
const activeProcs = new Map<string, ChildProcess>();
const downloadJobs = new Map<string, InstallerDownloadJob>();
const activeDownloads = new Map<string, AbortController>();
const jobEvents = new EventEmitter();
jobEvents.setMaxListeners(100);

let persistTimer: NodeJS.Timeout | null = null;

function persistJobsNow(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    ensureDirSafe(OUTPUT_DIR);
    if (!isInsideDir(OUTPUT_DIR, JOBS_FILE)) return;
    const list = [...jobs.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_JOBS);
    const tmpFile = `${JOBS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(list, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, JOBS_FILE);
  } catch {
    // Ignore persistence write errors on read-only mounts
  }
}

function schedulePersistJobs(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistJobsNow();
  }, 400);
}

function loadPersistedJobs(): void {
  try {
    if (!fs.existsSync(JOBS_FILE)) return;
    const raw = fs.readFileSync(JOBS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed.slice(0, MAX_JOBS)) {
      if (!item || typeof item !== 'object' || !SAFE_JOB_ID_RE.test(String(item.id || ''))) {
        continue;
      }
      const job = item as BuildJob;
      if (job.status === 'running' || job.status === 'queued') {
        job.status = 'failed';
        job.error = 'Server restarted while build was in progress.';
        job.finishedAt = job.finishedAt || new Date().toISOString();
      }
      const folderName =
        typeof job.folderName === 'string' && isBareSafeFilename(job.folderName)
          ? job.folderName
          : `build-${job.id}`;
      const jobDir = path.resolve(OUTPUT_DIR, folderName);
      if (isInsideDir(OUTPUT_DIR, jobDir)) {
        job.outputs = collectOutputs(jobDir);
      }
      jobs.set(job.id, job);
    }
  } catch {
    // Ignore corrupt or missing job history file
  }
}

function ensureDirSafe(dirPath: string): void {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch {
    // Allow read-only bind mounts such as /data/input:ro inside Docker
  }
}

function isInsideDir(baseDir: string, candidate: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(candidate);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function isBareSafeFilename(name: string): boolean {
  if (!name || name.length > 200) return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes('\0')) {
    return false;
  }
  return /^[A-Za-z0-9._-]+$/.test(name);
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }
  if (ipVer === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

function checkTools(): HostToolStatus[] {
  return REQUIRED_TOOLS.map((tool) => {
    try {
      execFileSync('which', [tool.name], { stdio: 'ignore' });
      return { name: tool.name, available: true, requiredFor: tool.requiredFor };
    } catch {
      return { name: tool.name, available: false, requiredFor: tool.requiredFor };
    }
  });
}

function isInstallerFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.iso') ||
    lower.endsWith('.iso.gz') ||
    lower.endsWith('.img') ||
    lower.endsWith('.img.gz')
  );
}

function isAllowedNetgateHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!lower || isPrivateOrLocalHost(lower)) return false;
  return (
    lower === 'netgate.com' ||
    lower.endsWith('.netgate.com') ||
    lower === 'pfsense.org' ||
    lower.endsWith('.pfsense.org')
  );
}

function validateNetgateDownloadUrl(rawUrl: string): { parsed?: URL; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { error: 'Installer download URL must be a valid HTTPS URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { error: 'Automated installer downloads require https://.' };
  }
  if (parsed.username || parsed.password) {
    return { error: 'Installer download URL cannot include embedded credentials.' };
  }
  if (!isAllowedNetgateHost(parsed.hostname)) {
    return {
      error: 'Automated downloads only allow official netgate.com and pfsense.org hosts.',
    };
  }
  return { parsed };
}

function listInstallersInDir(
  dirPath: string,
  source: 'input' | 'cache'
): Array<{ name: string; sizeBytes: number; modifiedAt: string; source: 'input' | 'cache' }> {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && isInstallerFilename(e.name) && isBareSafeFilename(e.name))
      .map((e) => {
        const full = path.resolve(dirPath, e.name);
        if (!isInsideDir(dirPath, full)) return null;
        const stat = fs.statSync(full);
        return {
          name: e.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          source,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function listInputInstallers(): Array<{
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  source: 'input' | 'cache';
}> {
  const byName = new Map<
    string,
    { name: string; sizeBytes: number; modifiedAt: string; source: 'input' | 'cache' }
  >();
  for (const item of listInstallersInDir(INSTALLER_CACHE_DIR, 'cache')) {
    byName.set(item.name, item);
  }
  for (const item of listInstallersInDir(INPUT_DIR, 'input')) {
    byName.set(item.name, item);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function resolveExistingInstallerPath(filename: string): string | null {
  if (!isBareSafeFilename(filename) || !isInstallerFilename(filename)) return null;
  const inputCandidate = path.resolve(INPUT_DIR, filename);
  if (isInsideDir(INPUT_DIR, inputCandidate) && fs.existsSync(inputCandidate)) {
    return inputCandidate;
  }
  const cacheCandidate = path.resolve(INSTALLER_CACHE_DIR, filename);
  if (isInsideDir(INSTALLER_CACHE_DIR, cacheCandidate) && fs.existsSync(cacheCandidate)) {
    return cacheCandidate;
  }
  return null;
}

function findMatchingInstallerForVersion(
  installerVersion: NetgateInstallerVersion
): { name: string; fullPath: string; source: 'input' | 'cache' } | null {
  const candidates = getInstallerCandidateFilenames(installerVersion);
  for (const name of candidates) {
    const inputCandidate = path.resolve(INPUT_DIR, name);
    if (isInsideDir(INPUT_DIR, inputCandidate) && fs.existsSync(inputCandidate)) {
      return { name, fullPath: inputCandidate, source: 'input' };
    }
    const cacheCandidate = path.resolve(INSTALLER_CACHE_DIR, name);
    if (isInsideDir(INSTALLER_CACHE_DIR, cacheCandidate) && fs.existsSync(cacheCandidate)) {
      return { name, fullPath: cacheCandidate, source: 'cache' };
    }
  }
  return null;
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return hash.digest('hex');
}

function pruneOldDownloadJobs(): void {
  if (downloadJobs.size <= MAX_DOWNLOAD_JOBS) return;
  const sorted = [...downloadJobs.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  while (downloadJobs.size > MAX_DOWNLOAD_JOBS && sorted.length > 0) {
    const oldest = sorted.shift();
    if (!oldest) break;
    if (
      oldest.status === 'downloading' ||
      oldest.status === 'verifying' ||
      oldest.status === 'decompressing' ||
      oldest.status === 'queued'
    ) {
      continue;
    }
    downloadJobs.delete(oldest.id);
  }
}

function formatDownloadError(err: unknown, url: URL): string {
  const parts: string[] = [];
  let cursor: unknown = err;
  for (let depth = 0; depth < 4 && cursor; depth += 1) {
    if (cursor instanceof Error) {
      const withCode = cursor as Error & { code?: unknown; cause?: unknown };
      const code = typeof withCode.code === 'string' && withCode.code ? `[${withCode.code}] ` : '';
      const msg = (withCode.message || '').trim();
      const entry = `${code}${msg}`.trim();
      if (entry && entry !== 'fetch failed' && entry !== 'Request was cancelled.' && !parts.includes(entry)) {
        parts.push(entry);
      }
      cursor = withCode.cause;
    } else {
      break;
    }
  }
  const detail = parts.join(' — ') || (err instanceof Error ? err.message : 'Unexpected network error.');
  const host = url.hostname;
  if (/proxy response \(/i.test(detail) || /ENOTFOUND|EAI_AGAIN/i.test(detail)) {
    return `Could not reach ${host} (${detail}). Direct outbound access to Netgate may be blocked in this environment—run inside your local Docker container or download the installer manually and place it in ./input-isos.`;
  }
  if (/HTTP (403|404)/.test(detail) || /HTML/i.test(detail)) {
    return detail;
  }
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|timed out/i.test(detail)) {
    return `Connection to ${host} failed (${detail}). Verify outbound HTTPS access or download the installer manually into ./input-isos.`;
  }
  if (/CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|TLS/i.test(detail)) {
    return `TLS verification failed for ${host} (${detail}). Check system CA certificates or download the installer manually into ./input-isos.`;
  }
  return `Download from ${host} failed: ${detail}. If this release requires free checkout from the Netgate Store, place the .iso/.img (or .gz) file in ./input-isos.`;
}

async function fetchNetgateWithRedirects(
  initialUrl: URL,
  signal: AbortSignal
): Promise<globalThis.Response> {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_DOWNLOAD_REDIRECTS; hop += 1) {
    const headerTimeout = new AbortController();
    const timer = setTimeout(() => headerTimeout.abort(new Error('Connection timed out waiting for mirror response.')), 30_000);
    const onParentAbort = () => headerTimeout.abort(signal.reason);
    if (signal.aborted) {
      clearTimeout(timer);
      throw signal.reason ?? new Error('Download cancelled.');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
    let response: globalThis.Response;
    try {
      response = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: headerTimeout.signal,
        headers: {
          'User-Agent': 'pfSense-Offline-Builder/1.0',
          'Accept-Encoding': 'identity',
        },
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onParentAbort);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Redirect response (${response.status}) was missing a Location header.`);
      }
      if (hop === MAX_DOWNLOAD_REDIRECTS) {
        throw new Error('Too many redirects while contacting the Netgate mirror.');
      }
      const nextUrl = new URL(location, current);
      const checked = validateNetgateDownloadUrl(nextUrl.toString());
      if (!checked.parsed || checked.error) {
        throw new Error(`Blocked redirect to disallowed destination: ${checked.error ?? nextUrl.hostname}`);
      }
      current = checked.parsed;
      continue;
    }
    return response;
  }
  throw new Error('Exceeded maximum redirect hops.');
}

async function runInstallerDownloadJob(
  job: InstallerDownloadJob,
  initialUrl: URL,
  expectedSha256: string,
  controller: AbortController
): Promise<void> {
  ensureDirSafe(INSTALLER_CACHE_DIR);
  const isGzip = initialUrl.pathname.toLowerCase().endsWith('.gz');
  const finalIsoPath = path.resolve(INSTALLER_CACHE_DIR, job.filename);
  const tempDownloadPath = path.resolve(
    INSTALLER_CACHE_DIR,
    `${job.filename}.${job.id}.part${isGzip ? '.gz' : ''}`
  );
  const tempIsoPath = path.resolve(INSTALLER_CACHE_DIR, `${job.filename}.${job.id}.tmp`);

  if (
    !isInsideDir(INSTALLER_CACHE_DIR, finalIsoPath) ||
    !isInsideDir(INSTALLER_CACHE_DIR, tempDownloadPath) ||
    !isInsideDir(INSTALLER_CACHE_DIR, tempIsoPath)
  ) {
    job.status = 'failed';
    job.error = 'Resolved installer target path fell outside the cache directory.';
    job.finishedAt = new Date().toISOString();
    activeDownloads.delete(job.id);
    return;
  }

  try {
    job.status = 'downloading';
    const response = await fetchNetgateWithRedirects(initialUrl, controller.signal);
    if (!response.ok) {
      if (response.status === 403 || response.status === 404) {
        throw new Error(
          `Netgate mirror returned HTTP ${response.status} for ${path.basename(initialUrl.pathname)}. ` +
            `This release may require free Netgate Store checkout (shop.netgate.com/products/netgate-installer)—download the .iso/.img (or .gz) manually and place it in ./input-isos.`
        );
      }
      throw new Error(`Netgate mirror returned HTTP ${response.status} ${response.statusText}.`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error(
        `Netgate mirror returned an HTML page instead of an installer binary for ${path.basename(initialUrl.pathname)}. ` +
          `Download the image manually from shop.netgate.com/products/netgate-installer and place it in ./input-isos.`
      );
    }

    const serverAlreadyGunzipped = (response.headers.get('content-encoding') || '').toLowerCase().includes('gzip');
    const shouldDecompress = isGzip && !serverAlreadyGunzipped;

    const contentLengthHeader = response.headers.get('content-length');
    const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(parsedLength) && parsedLength > 0) {
      if (parsedLength > MAX_INSTALLER_DOWNLOAD_BYTES) {
        throw new Error('Remote installer file exceeds the 2 GB safety limit.');
      }
      job.totalBytes = parsedLength;
    }

    if (!response.body) {
      throw new Error('Response body was empty.');
    }

    const archiveHash = crypto.createHash('sha256');
    const fileStream = fs.createWriteStream(tempDownloadPath, { mode: 0o644 });
    const reader = response.body.getReader();

    try {
      while (true) {
        if (controller.signal.aborted) {
          await reader.cancel().catch(() => {});
          throw controller.signal.reason ?? new Error('Download cancelled.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        job.bytesDownloaded += value.byteLength;
        if (job.bytesDownloaded > MAX_INSTALLER_DOWNLOAD_BYTES) {
          throw new Error('Download exceeded the 2 GB safety limit.');
        }
        if (job.totalBytes && job.totalBytes > 0) {
          job.percent = Math.min(99, Math.round((job.bytesDownloaded / job.totalBytes) * 100));
        }
        archiveHash.update(value);
        if (!fileStream.write(value)) {
          await new Promise<void>((resolve, reject) => {
            const onDrain = () => {
              cleanup();
              resolve();
            };
            const onError = (err: Error) => {
              cleanup();
              reject(err);
            };
            const cleanup = () => {
              fileStream.off('drain', onDrain);
              fileStream.off('error', onError);
            };
            fileStream.on('drain', onDrain);
            fileStream.on('error', onError);
          });
        }
      }
      await new Promise<void>((resolve, reject) => {
        fileStream.end(() => resolve());
        fileStream.on('error', reject);
      });
    } finally {
      reader.releaseLock();
      if (!fileStream.closed) {
        fileStream.destroy();
      }
    }

    const archiveDigest = archiveHash.digest('hex');

    if (shouldDecompress) {
      job.status = 'decompressing';
      await pipeline(
        fs.createReadStream(tempDownloadPath),
        zlib.createGunzip(),
        fs.createWriteStream(tempIsoPath, { mode: 0o644 }),
        { signal: controller.signal }
      );
      safeUnlink(tempDownloadPath);
    } else {
      fs.renameSync(tempDownloadPath, tempIsoPath);
    }

    job.status = 'verifying';
    const finalDigest = shouldDecompress ? await computeFileSha256(tempIsoPath) : archiveDigest;
    if (expectedSha256) {
      const normalized = expectedSha256.toLowerCase();
      const matches = finalDigest.toLowerCase() === normalized || archiveDigest.toLowerCase() === normalized;
      if (!matches) {
        throw new Error(
          `SHA256 mismatch! Expected ${normalized}, got ${finalDigest} (archive: ${archiveDigest}).`
        );
      }
    }

    fs.renameSync(tempIsoPath, finalIsoPath);
    job.sha256 = finalDigest;
    job.savedPath = finalIsoPath;
    job.percent = 100;
    job.status = 'completed';
    job.finishedAt = new Date().toISOString();
  } catch (err) {
    safeUnlink(tempDownloadPath);
    safeUnlink(tempIsoPath);
    if (controller.signal.aborted || job.status === 'cancelled') {
      job.status = 'cancelled';
      job.error = 'Download cancelled by user.';
    } else {
      job.status = 'failed';
      job.error = formatDownloadError(err, initialUrl);
    }
    job.finishedAt = new Date().toISOString();
  } finally {
    activeDownloads.delete(job.id);
    pruneOldDownloadJobs();
  }
}

function sanitizeBuildPayload(raw: unknown): {
  config?: BuildConfig;
  dryRun: boolean;
  installerFilename?: string;
  configXmlContent?: string;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { dryRun: true, error: 'Request body must be a JSON object.' };
  }
  const body = raw as Record<string, unknown>;
  const cfgRaw = (body.config && typeof body.config === 'object' ? body.config : body) as Record<
    string,
    unknown
  >;
  const dryRun = body.dryRun === true;

  const version = String(cfgRaw.version ?? DEFAULT_CONFIG.version) as PfSenseVersion;
  if (!ALLOW_VERSIONS.has(version)) {
    return { dryRun, error: `Unsupported pfSense version: ${version}` };
  }

  const installerVersion = String(
    cfgRaw.installerVersion ?? DEFAULT_CONFIG.installerVersion
  ) as NetgateInstallerVersion;
  if (!ALLOW_INSTALLERS.has(installerVersion)) {
    return { dryRun, error: `Unsupported installer version: ${installerVersion}` };
  }

  const mediaFormat = String(cfgRaw.mediaFormat ?? DEFAULT_CONFIG.mediaFormat) as MediaFormat;
  if (!ALLOW_MEDIA.has(mediaFormat)) {
    return { dryRun, error: `Unsupported media format: ${mediaFormat}` };
  }

  const consoleMode = String(cfgRaw.consoleMode ?? DEFAULT_CONFIG.consoleMode) as ConsoleMode;
  if (!ALLOW_CONSOLE.has(consoleMode)) {
    return { dryRun, error: `Unsupported console mode: ${consoleMode}` };
  }

  const primaryConsole = String(
    cfgRaw.primaryConsole ?? DEFAULT_CONFIG.primaryConsole
  ) as PrimaryConsole;
  if (!ALLOW_PRIMARY.has(primaryConsole)) {
    return { dryRun, error: `Unsupported primary console: ${primaryConsole}` };
  }

  const baudRate = String(cfgRaw.baudRate ?? DEFAULT_CONFIG.baudRate) as BaudRate;
  if (!ALLOW_BAUD.has(baudRate)) {
    return { dryRun, error: `Unsupported baud rate: ${baudRate}` };
  }

  const comPort = String(cfgRaw.comPort ?? DEFAULT_CONFIG.comPort) as ComPort;
  if (!ALLOW_COM.has(comPort)) {
    return { dryRun, error: `Unsupported COM port: ${comPort}` };
  }

  const mirrorMode = String(cfgRaw.mirrorMode ?? DEFAULT_CONFIG.mirrorMode) as MirrorMode;
  if (!ALLOW_MIRROR.has(mirrorMode)) {
    return { dryRun, error: `Unsupported mirror mode: ${mirrorMode}` };
  }

  let customMirrorUrl = String(cfgRaw.customMirrorUrl ?? '').trim();
  if (mirrorMode === 'custom') {
    let parsed: URL;
    try {
      parsed = new URL(customMirrorUrl);
    } catch {
      return { dryRun, error: 'Custom mirror URL must be a valid HTTP or HTTPS URL.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { dryRun, error: 'Custom mirror URL must use http:// or https://.' };
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return { dryRun, error: 'Custom mirror URL cannot target local or private network addresses.' };
    }
    customMirrorUrl = parsed.toString().replace(/\/$/, '');
  }

  const signatureMode = String(
    cfgRaw.signatureMode ?? DEFAULT_CONFIG.signatureMode
  ) as SignatureMode;
  if (!ALLOW_SIG.has(signatureMode)) {
    return { dryRun, error: `Unsupported signature mode: ${signatureMode}` };
  }

  const patchStrategy = String(
    cfgRaw.patchStrategy ?? DEFAULT_CONFIG.patchStrategy
  ) as PatchStrategy;
  if (!ALLOW_PATCH.has(patchStrategy)) {
    return { dryRun, error: `Unsupported patch strategy: ${patchStrategy}` };
  }

  const volumeLabel = String(cfgRaw.volumeLabel ?? DEFAULT_CONFIG.volumeLabel).trim();
  if (!VOLUME_LABEL_RE.test(volumeLabel)) {
    return { dryRun, error: 'Volume label must be 1–32 uppercase letters, digits, or underscores.' };
  }

  const installerSha256 = String(cfgRaw.installerSha256 ?? '').trim();
  if (installerSha256 && !SHA256_RE.test(installerSha256)) {
    return { dryRun, error: 'Installer SHA256 must be 64 hexadecimal characters.' };
  }

  const installerSourceMode = String(
    cfgRaw.installerSourceMode ?? DEFAULT_CONFIG.installerSourceMode
  ) as InstallerSourceMode;
  if (!ALLOW_SOURCE_MODES.has(installerSourceMode)) {
    return { dryRun, error: `Unsupported installer source mode: ${installerSourceMode}` };
  }

  let installerDownloadUrl = String(
    cfgRaw.installerDownloadUrl ?? DEFAULT_CONFIG.installerDownloadUrl
  ).trim();
  if (installerSourceMode === 'download') {
    const urlCheck = validateNetgateDownloadUrl(installerDownloadUrl);
    if (!urlCheck.parsed || urlCheck.error) {
      return {
        dryRun,
        error: urlCheck.error || 'Installer download URL must be a valid HTTPS Netgate/pfSense URL.',
      };
    }
    installerDownloadUrl = urlCheck.parsed.toString();
  }

  const defaultInstallerIso =
    installerVersion === '26.10-BETA'
      ? INSTALLER_FILENAMES['26.10-BETA']
      : INSTALLER_FILENAMES['v1.2-RELEASE'];

  const requestedIso = String(body.installerFile ?? defaultInstallerIso).trim();
  if (installerSourceMode === 'local') {
    if (!isBareSafeFilename(requestedIso) || !isInstallerFilename(requestedIso)) {
      return {
        dryRun,
        error:
          'Selected installer filename must be a plain .iso, .iso.gz, .img, or .img.gz filename inside the input directory.',
      };
    }
  }

  let configXmlContent: string | undefined;
  const embedConfigXml = cfgRaw.embedConfigXml === true;
  if (embedConfigXml && typeof body.configXmlContent === 'string' && body.configXmlContent.trim()) {
    const xml = body.configXmlContent;
    if (Buffer.byteLength(xml, 'utf8') > MAX_CONFIG_XML_BYTES) {
      return { dryRun, error: 'Embedded config.xml exceeds the 256 KB size limit.' };
    }
    if (xml.includes('\0') || !/<pfsense[\s>]/i.test(xml)) {
      return { dryRun, error: 'Embedded config.xml must be a valid pfSense XML file containing <pfsense>.' };
    }
    configXmlContent = xml;
  }

  const config: BuildConfig = {
    ...DEFAULT_CONFIG,
    version,
    installerVersion,
    installerSourceMode,
    installerPath: path.join(INPUT_DIR, isBareSafeFilename(requestedIso) ? requestedIso : defaultInstallerIso),
    installerDownloadUrl,
    installerSha256,
    mediaFormat,
    consoleMode,
    primaryConsole,
    baudRate,
    comPort,
    hostOs: 'linux',
    mirrorMode,
    customMirrorUrl,
    signatureMode,
    patchStrategy,
    fullRepoMirror: cfgRaw.fullRepoMirror !== false,
    includeBaseDebug: cfgRaw.includeBaseDebug === true,
    embedConfigXml: Boolean(configXmlContent),
    configXmlPath: configXmlContent ? 'config.xml' : '',
    volumeLabel,
    outputDir: OUTPUT_DIR,
    cacheDir: CACHE_DIR,
    memstickSizeMb: Number.isFinite(Number(cfgRaw.memstickSizeMb))
      ? Math.max(1024, Math.min(32768, Math.round(Number(cfgRaw.memstickSizeMb))))
      : DEFAULT_CONFIG.memstickSizeMb,
    persistConsoleOnTarget: cfgRaw.persistConsoleOnTarget !== false,
    enableOnlineFallback: cfgRaw.enableOnlineFallback === true,
    interactivePrompts: false,
    standaloneSingleFile: true,
  };

  return {
    config,
    dryRun,
    installerFilename: isBareSafeFilename(requestedIso) ? requestedIso : defaultInstallerIso,
    configXmlContent,
  };
}

function appendLog(job: BuildJob, line: string): void {
  const clean = line.replace(/\r/g, '');
  if (!clean) return;
  job.logs.push(clean);
  if (job.logs.length > MAX_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
  }
  jobEvents.emit(`log:${job.id}`, clean);
  schedulePersistJobs();
}

function emitJobStatus(job: BuildJob): void {
  jobEvents.emit(`status:${job.id}`, {
    status: job.status,
    exitCode: job.exitCode,
    error: job.error,
    finishedAt: job.finishedAt,
    outputs: job.outputs,
  });
  persistJobsNow();
}

function formatBuildTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function formatComPortSlug(comPort: string): string {
  const map: Record<string, string> = {
    '0x3f8': 'com1',
    '0x2f8': 'com2',
    '0x3e8': 'com3',
    '0x2e8': 'com4',
  };
  return map[comPort.toLowerCase()] ?? comPort.toLowerCase().replace(/^0x/, 'io').replace(/[^a-z0-9]/g, '');
}

function buildFolderName(config: BuildConfig, dryRun: boolean, id: string, createdAt: Date): string {
  const version = config.version.replace(/[^A-Za-z0-9._-]/g, '-');
  const media = config.mediaFormat === 'both' ? 'iso-img' : config.mediaFormat;
  const consolePart =
    config.consoleMode === 'vga'
      ? 'vga'
      : `${config.consoleMode}-${config.baudRate}-${formatComPortSlug(config.comPort)}`;
  const flags: string[] = [];
  if (config.fullRepoMirror) flags.push('fullrepo');
  if (config.configXmlPath) flags.push('cfg');
  if (dryRun) flags.push('dryrun');
  const stamp = formatBuildTimestamp(createdAt);
  const shortId = id.slice(0, 8);
  return [`pfSense-${version}`, media, consolePart, ...flags, stamp, shortId]
    .join('-')
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .slice(0, 140);
}

function resolveJobDir(jobId: string): string | null {
  if (!SAFE_JOB_ID_RE.test(jobId)) return null;
  const job = jobs.get(jobId);
  if (job?.folderName && isBareSafeFilename(job.folderName)) {
    const namedDir = path.resolve(OUTPUT_DIR, job.folderName);
    if (isInsideDir(OUTPUT_DIR, namedDir) && fs.existsSync(namedDir)) {
      return namedDir;
    }
  }
  const legacyDir = path.resolve(OUTPUT_DIR, `build-${jobId}`);
  if (isInsideDir(OUTPUT_DIR, legacyDir) && fs.existsSync(legacyDir)) {
    return legacyDir;
  }
  const suffix = `-${jobId.slice(0, 8)}`;
  try {
    for (const entry of fs.readdirSync(OUTPUT_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isBareSafeFilename(entry.name)) continue;
      if (entry.name.endsWith(suffix)) {
        const candidate = path.resolve(OUTPUT_DIR, entry.name);
        if (isInsideDir(OUTPUT_DIR, candidate)) return candidate;
      }
    }
  } catch {
    // Ignore scan errors
  }
  return null;
}

function collectAllCompiledArtifacts(): CompiledMediaArtifact[] {
  const results: CompiledMediaArtifact[] = [];
  const jobsByFolder = new Map<string, BuildJob>();
  for (const job of jobs.values()) {
    if (job.folderName) jobsByFolder.set(job.folderName, job);
    jobsByFolder.set(`build-${job.id}`, job);
  }
  try {
    const entries = fs.readdirSync(OUTPUT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || !isBareSafeFilename(entry.name)) {
        continue;
      }
      let job = jobsByFolder.get(entry.name);
      let jobId = job?.id ?? '';
      if (!jobId && entry.name.startsWith('build-')) {
        const candidateId = entry.name.slice('build-'.length);
        if (SAFE_JOB_ID_RE.test(candidateId)) {
          jobId = candidateId;
          job = jobs.get(candidateId);
        }
      }
      if (!jobId) continue;
      const jobDir = path.resolve(OUTPUT_DIR, entry.name);
      if (!isInsideDir(OUTPUT_DIR, jobDir)) continue;
      const files = fs.readdirSync(jobDir, { withFileTypes: true });
      for (const f of files) {
        if (!f.isFile() || !isBareSafeFilename(f.name)) continue;
        if (!f.name.endsWith('.iso') && !f.name.endsWith('.img') && f.name !== 'SHA256SUMS') {
          continue;
        }
        const full = path.resolve(jobDir, f.name);
        if (!isInsideDir(jobDir, full)) continue;
        const stat = fs.statSync(full);
        results.push({
          jobId,
          folderName: entry.name,
          filename: f.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          downloadUrl: `/api/builds/${jobId}/download/${encodeURIComponent(f.name)}`,
          version: job?.config.version,
          mediaFormat: job?.config.mediaFormat,
          consoleMode: job?.config.consoleMode,
          createdAt: job?.createdAt,
        });
      }
    }
  } catch {
    // Ignore scan errors
  }
  return results.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

function collectOutputs(jobDir: string): BuildJobOutputFile[] {
  try {
    const entries = fs.readdirSync(jobDir, { withFileTypes: true });
    return entries
      .filter(
        (e) =>
          e.isFile() &&
          (e.name.endsWith('.iso') || e.name.endsWith('.img') || e.name === 'SHA256SUMS')
      )
      .map((e) => {
        const stat = fs.statSync(path.join(jobDir, e.name));
        return { name: e.name, sizeBytes: stat.size };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function pruneOldJobs(): void {
  if (jobs.size <= MAX_JOBS) return;
  const sorted = [...jobs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  while (jobs.size > MAX_JOBS && sorted.length > 0) {
    const oldest = sorted.shift();
    if (!oldest || oldest.status === 'running') continue;
    jobs.delete(oldest.id);
  }
}

ensureDirSafe(INPUT_DIR);
ensureDirSafe(CACHE_DIR);
ensureDirSafe(INSTALLER_CACHE_DIR);
ensureDirSafe(OUTPUT_DIR);
loadPersistedJobs();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const tools = checkTools();
  const missingTools = tools.filter((t) => CORE_TOOL_NAMES.has(t.name) && !t.available).map((t) => t.name);
  const inDocker = fs.existsSync('/.dockerenv');
  res.json({
    ok: true,
    platform: process.platform,
    inDocker,
    inputDir: INPUT_DIR,
    cacheDir: CACHE_DIR,
    outputDir: OUTPUT_DIR,
    tools,
    missingTools,
    readyToBuild: missingTools.length === 0,
    installers: listInputInstallers(),
  });
});

app.get('/api/installers', (_req: Request, res: Response) => {
  res.json({
    inputDir: INPUT_DIR,
    installerCacheDir: INSTALLER_CACHE_DIR,
    installers: listInputInstallers(),
  });
});

app.get('/api/installers/downloads', (_req: Request, res: Response) => {
  const downloads = [...downloadJobs.values()].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt)
  );
  res.json({ downloads });
});

app.get('/api/installers/downloads/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid download ID.' });
    return;
  }
  const job = downloadJobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Download job not found.' });
    return;
  }
  res.json(job);
});

app.post('/api/installers/download', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const version = String(body.version ?? DEFAULT_CONFIG.version) as PfSenseVersion;
  if (!ALLOW_VERSIONS.has(version)) {
    res.status(400).json({ error: `Unsupported pfSense version: ${version}` });
    return;
  }

  const releaseSpec = getInstallerSpecForVersion(version);
  const installerVersion = String(
    body.installerVersion ?? releaseSpec.installerVersion
  ) as NetgateInstallerVersion;
  if (!ALLOW_INSTALLERS.has(installerVersion)) {
    res.status(400).json({ error: `Unsupported installer version: ${installerVersion}` });
    return;
  }

  const rawUrl = String(body.url ?? releaseSpec.downloadUrl).trim();
  const urlCheck = validateNetgateDownloadUrl(rawUrl);
  if (!urlCheck.parsed || urlCheck.error) {
    res.status(400).json({ error: urlCheck.error || 'Invalid download URL.' });
    return;
  }

  const sha256 = String(body.sha256 ?? '').trim();
  if (sha256 && !SHA256_RE.test(sha256)) {
    res.status(400).json({ error: 'SHA256 must be exactly 64 hexadecimal characters.' });
    return;
  }

  const pathBase = path.basename(urlCheck.parsed.pathname);
  const lowerBase = pathBase.toLowerCase();
  const derivedName =
    lowerBase.endsWith('.iso.gz') || lowerBase.endsWith('.img.gz')
      ? pathBase.slice(0, -3)
      : lowerBase.endsWith('.iso') || lowerBase.endsWith('.img')
      ? pathBase
      : releaseSpec.filename;
  const filename =
    isBareSafeFilename(derivedName) &&
    (derivedName.toLowerCase().endsWith('.iso') || derivedName.toLowerCase().endsWith('.img'))
      ? derivedName
      : releaseSpec.filename;

  const existingActive = [...downloadJobs.values()].find(
    (j) =>
      j.filename === filename &&
      j.url === urlCheck.parsed!.toString() &&
      (j.status === 'queued' ||
        j.status === 'downloading' ||
        j.status === 'decompressing' ||
        j.status === 'verifying')
  );
  if (existingActive) {
    res.status(200).json(existingActive);
    return;
  }

  const job: InstallerDownloadJob = {
    id: crypto.randomUUID(),
    version,
    installerVersion,
    filename,
    url: urlCheck.parsed.toString(),
    status: 'queued',
    bytesDownloaded: 0,
    totalBytes: null,
    percent: null,
    startedAt: new Date().toISOString(),
  };

  downloadJobs.set(job.id, job);
  const controller = new AbortController();
  activeDownloads.set(job.id, controller);
  void runInstallerDownloadJob(job, urlCheck.parsed, sha256, controller);

  res.status(202).json(job);
});

app.post('/api/installers/downloads/:id/cancel', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid download ID.' });
    return;
  }
  const job = downloadJobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Download job not found.' });
    return;
  }
  const controller = activeDownloads.get(id);
  if (controller) {
    job.status = 'cancelled';
    controller.abort();
  }
  res.json(job);
});

app.get('/api/artifacts', (_req: Request, res: Response) => {
  res.json({
    outputDir: OUTPUT_DIR,
    artifacts: collectAllCompiledArtifacts(),
  });
});

app.get('/api/builds', (_req: Request, res: Response) => {
  const list = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ builds: list });
});

app.get('/api/builds/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid build ID.' });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Build job not found.' });
    return;
  }
  res.json(job);
});

app.get('/api/builds/:id/stream', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid build ID.' });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Build job not found.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('snapshot', {
    id: job.id,
    status: job.status,
    logs: job.logs,
    outputs: job.outputs,
    exitCode: job.exitCode,
    error: job.error,
    finishedAt: job.finishedAt,
  });

  if (job.status !== 'running' && job.status !== 'queued') {
    res.end();
    return;
  }

  const onLog = (line: string) => sendEvent('log', { line });
  const onStatus = (payload: { status: string }) => {
    sendEvent('status', payload);
    if (payload.status !== 'running' && payload.status !== 'queued') {
      cleanup();
      res.end();
    }
  };
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  const cleanup = () => {
    clearInterval(keepAlive);
    jobEvents.off(`log:${id}`, onLog);
    jobEvents.off(`status:${id}`, onStatus);
  };

  jobEvents.on(`log:${id}`, onLog);
  jobEvents.on(`status:${id}`, onStatus);
  req.on('close', cleanup);
});

app.post('/api/builds', (req: Request, res: Response) => {
  const parsed = sanitizeBuildPayload(req.body);
  if (!parsed.config || !parsed.installerFilename || parsed.error) {
    res.status(400).json({ error: parsed.error || 'Invalid build request.' });
    return;
  }

  const { config, dryRun, installerFilename, configXmlContent } = parsed;
  const existingLocalIso = resolveExistingInstallerPath(installerFilename);
  const fallbackIso = path.resolve(INPUT_DIR, installerFilename);
  if (!isInsideDir(INPUT_DIR, fallbackIso)) {
    res.status(400).json({ error: 'Invalid installer path.' });
    return;
  }
  const matchedAnyInstaller = findMatchingInstallerForVersion(config.installerVersion);
  const resolvedIso = existingLocalIso ?? matchedAnyInstaller?.fullPath ?? fallbackIso;
  const existingCachedForDownload =
    config.installerSourceMode === 'download'
      ? matchedAnyInstaller?.fullPath ?? resolveExistingInstallerPath(getInstallerSpecForVersion(config.version).filename)
      : null;

  if (!dryRun) {
    const runningReal = [...jobs.values()].some((j) => j.status === 'running' && !j.dryRun);
    if (runningReal) {
      res.status(409).json({ error: 'Another full image build is already running. Cancel it or wait until it finishes.' });
      return;
    }
    const tools = checkTools();
    const missing = tools.filter((t) => CORE_TOOL_NAMES.has(t.name) && !t.available).map((t) => t.name);
    if (missing.length > 0) {
      res.status(503).json({
        error: `Missing container build tools: ${missing.join(', ')}. Run this app inside the provided Docker image to compile full offline images.`,
      });
      return;
    }
    if (config.installerSourceMode === 'local' && !existingLocalIso && !matchedAnyInstaller) {
      const availableList = listInputInstallers().map((i) => i.name);
      const foundNote = availableList.length
        ? ` Found: ${availableList.join(', ')}.`
        : ' No .iso, .iso.gz, .img, or .img.gz images were detected yet.';
      res.status(400).json({
        error: `Installer image "${installerFilename}" was not found in ${INPUT_DIR} or ${INSTALLER_CACHE_DIR}.${foundNote} Place the installer file in ./input-isos or switch to Auto-Download URL.`,
      });
      return;
    }
  }

  const id = crypto.randomUUID();
  const createdDate = new Date();
  const folderName = buildFolderName(
    { ...config, configXmlPath: configXmlContent ? 'config.xml' : '' },
    dryRun,
    id,
    createdDate
  );
  const jobDir = path.resolve(OUTPUT_DIR, folderName);
  if (!isInsideDir(OUTPUT_DIR, jobDir)) {
    res.status(500).json({ error: 'Invalid job output path.' });
    return;
  }
  ensureDirSafe(jobDir);

  let stagedConfigXmlPath = '';
  if (configXmlContent) {
    stagedConfigXmlPath = path.resolve(jobDir, 'config.xml');
    if (!isInsideDir(jobDir, stagedConfigXmlPath)) {
      res.status(400).json({ error: 'Invalid config.xml target path.' });
      return;
    }
    fs.writeFileSync(stagedConfigXmlPath, configXmlContent, { mode: 0o600 });
  }

  const jobConfig: BuildConfig = {
    ...config,
    installerPath: resolvedIso,
    configXmlPath: stagedConfigXmlPath ? 'config.xml' : '',
    cacheDir: CACHE_DIR,
    outputDir: jobDir,
  };

  const scriptPath = path.join(jobDir, 'build-offline-pfsense.sh');
  const scriptContent = generateBuildScript(jobConfig);
  fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });

  const createdIso = createdDate.toISOString();
  const job: BuildJob = {
    id,
    folderName,
    createdAt: createdIso,
    startedAt: createdIso,
    status: 'running',
    dryRun,
    hasConfigXml: Boolean(stagedConfigXmlPath),
    config: jobConfig,
    logs: [
      `[server] Job ${id} started (${dryRun ? 'dry-run' : 'full offline compile'})`,
      `[server] Build folder: ${folderName}`,
    ],
    outputs: [],
  };
  jobs.set(id, job);
  pruneOldJobs();
  persistJobsNow();

  const args: string[] = [
    scriptPath,
    '--non-interactive',
    '--yes',
    '-r',
    jobConfig.version,
    '--installer',
    jobConfig.installerVersion,
    '-m',
    jobConfig.mediaFormat,
    '-c',
    jobConfig.consoleMode,
    '-p',
    jobConfig.primaryConsole,
    '-b',
    jobConfig.baudRate,
    '--com-port',
    jobConfig.comPort,
    '--mirror-mode',
    jobConfig.mirrorMode,
    '--sig-mode',
    jobConfig.signatureMode,
    '--patch-strategy',
    jobConfig.patchStrategy,
    jobConfig.fullRepoMirror ? '--full-mirror' : '--base-only',
    jobConfig.persistConsoleOnTarget ? '--persist-console' : '--no-persist-console',
    '--cache-dir',
    CACHE_DIR,
    '-v',
    jobConfig.volumeLabel,
    '-o',
    jobDir,
  ];
  if (jobConfig.installerSourceMode === 'download') {
    if (existingCachedForDownload) {
      appendLog(job, `[server] Reusing cached installer ISO: ${existingCachedForDownload}`);
      args.push('-i', existingCachedForDownload);
    } else {
      args.push('--installer-url', jobConfig.installerDownloadUrl);
    }
  } else {
    args.push('-i', resolvedIso);
  }
  if (jobConfig.installerSha256) {
    args.push('--sha256', jobConfig.installerSha256);
  }
  if (stagedConfigXmlPath) {
    args.push('--config-xml', stagedConfigXmlPath);
  }
  if (jobConfig.mirrorMode === 'custom' && jobConfig.customMirrorUrl) {
    args.push('--mirror-url', jobConfig.customMirrorUrl);
  }
  if (jobConfig.includeBaseDebug) {
    args.push('--debug');
  }
  if (jobConfig.enableOnlineFallback) {
    args.push('--online-fallback');
  }
  if (dryRun) {
    args.push('--dry-run');
  }

  const child = spawn('bash', args, { shell: false, cwd: jobDir });
  activeProcs.set(id, child);

  child.stdout.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      appendLog(job, line);
    }
  });

  child.stderr.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      appendLog(job, line);
    }
  });

  child.on('error', (err: Error) => {
    activeProcs.delete(id);
    job.status = 'failed';
    job.error = err.message;
    job.finishedAt = new Date().toISOString();
    appendLog(job, `[server] Process error: ${err.message}`);
    emitJobStatus(job);
  });

  child.on('close', (code: number | null) => {
    activeProcs.delete(id);
    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    if (job.status === 'cancelled') {
      appendLog(job, '[server] Build cancelled.');
      emitJobStatus(job);
      return;
    }
    if (code === 0) {
      job.status = 'completed';
      job.outputs = collectOutputs(jobDir);
      appendLog(job, `[server] Completed with exit code 0.`);
    } else {
      job.status = 'failed';
      job.error = `Build script exited with code ${code ?? 'unknown'}.`;
      appendLog(job, `[server] Failed with exit code ${code ?? 'unknown'}.`);
    }
    emitJobStatus(job);
  });

  res.status(202).json(job);
});

app.post('/api/builds/:id/cancel', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid build ID.' });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Build job not found.' });
    return;
  }
  const proc = activeProcs.get(id);
  if (proc && job.status === 'running') {
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    proc.kill('SIGTERM');
    appendLog(job, '[server] Cancellation signal sent.');
    emitJobStatus(job);
    res.json(job);
    return;
  }
  res.json(job);
});

function removeBuildJobDir(jobId: string): boolean {
  const jobDir = resolveJobDir(jobId);
  if (!jobDir) return false;
  const resolvedOut = path.resolve(OUTPUT_DIR);
  if (jobDir === resolvedOut || !isInsideDir(OUTPUT_DIR, jobDir)) {
    return false;
  }
  try {
    const stat = fs.lstatSync(jobDir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
    fs.rmSync(jobDir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

app.delete('/api/builds', (req: Request, res: Response) => {
  const deleteFiles = req.query.deleteFiles === 'true';
  let removedCount = 0;
  let keptRunningCount = 0;
  let deletedFolders = 0;

  for (const [id, job] of [...jobs.entries()]) {
    const isActive =
      job.status === 'running' || job.status === 'queued' || activeProcs.has(id);
    if (isActive) {
      keptRunningCount += 1;
      continue;
    }
    if (deleteFiles && removeBuildJobDir(id)) {
      deletedFolders += 1;
    }
    jobs.delete(id);
    removedCount += 1;
  }

  persistJobsNow();
  const remaining = [...jobs.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  res.json({
    ok: true,
    removedCount,
    keptRunningCount,
    deletedFolders,
    builds: remaining,
  });
});

app.delete('/api/builds/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid build ID.' });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Build job not found.' });
    return;
  }
  const isActive =
    job.status === 'running' || job.status === 'queued' || activeProcs.has(id);
  if (isActive) {
    res.status(409).json({
      error: 'Cannot delete a running or queued build. Cancel it first.',
    });
    return;
  }
  const deleteFiles = req.query.deleteFiles === 'true';
  const deletedFolder = deleteFiles ? removeBuildJobDir(id) : false;
  jobs.delete(id);
  persistJobsNow();
  res.json({ ok: true, id, deletedFolder });
});

app.get('/api/builds/:id/download/:filename', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const filename = String(req.params.filename || '');
  if (!SAFE_JOB_ID_RE.test(id) || !isBareSafeFilename(filename)) {
    res.status(400).json({ error: 'Invalid download request.' });
    return;
  }
  if (!filename.endsWith('.iso') && !filename.endsWith('.img') && filename !== 'SHA256SUMS') {
    res.status(400).json({ error: 'Only .iso, .img, and SHA256SUMS files can be downloaded.' });
    return;
  }
  const jobDir = resolveJobDir(id);
  if (!jobDir) {
    res.status(404).json({ error: 'Build folder not found.' });
    return;
  }
  const filePath = path.resolve(jobDir, filename);
  if (!isInsideDir(OUTPUT_DIR, jobDir) || !isInsideDir(jobDir, filePath)) {
    res.status(400).json({ error: 'Invalid file path.' });
    return;
  }
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Artifact not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(filePath, filename);
});

async function startServer() {
  if (NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = [
      path.join(APP_ROOT, 'dist'),
      path.join(__dirname, 'dist'),
      path.resolve(process.cwd(), 'dist'),
    ].find((candidate) => fs.existsSync(path.join(candidate, 'index.html'))) ?? path.join(APP_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`pfSense Offline Builder server listening on http://0.0.0.0:${PORT} (${NODE_ENV})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
