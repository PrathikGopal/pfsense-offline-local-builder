import { RELEASE_SPECS } from '../data/catalog';
import type { BuildConfig, SizeBreakdown, ValidationIssue } from '../types/builder';

const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;
const VOLUME_LABEL_REGEX = /^[A-Z0-9_]{1,32}$/;

export function estimateMediaSize(config: BuildConfig): SizeBreakdown {
  const spec = RELEASE_SPECS[config.version];
  const mirrorFactor = config.fullRepoMirror ? 1.0 : 0.52;
  const debugMb = config.includeBaseDebug ? 210 : 0;

  const installerMb = spec.estimatedInstallerMb;
  const coreRepoMb = Math.round(spec.estimatedCoreMb * mirrorFactor) + debugMb;
  const mainBaseMb = Math.round(spec.estimatedMainBaseMb * mirrorFactor);

  const rawPayloadMb = installerMb + coreRepoMb + mainBaseMb;
  const filesystemOverheadMb = Math.round(rawPayloadMb * 0.08 + 64);
  const totalEstimatedMb = rawPayloadMb + filesystemOverheadMb;

  return {
    installerMb,
    coreRepoMb,
    mainBaseMb,
    filesystemOverheadMb,
    totalEstimatedMb,
    fitsCd700Mb: totalEstimatedMb <= 700,
    fitsDvd4700Mb: totalEstimatedMb <= 4480,
    fitsUsb4000Mb: totalEstimatedMb <= 3800,
    fitsUsb8000Mb: totalEstimatedMb <= 7600,
  };
}

export function validateConfig(config: BuildConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const spec = RELEASE_SPECS[config.version];
  const size = estimateMediaSize(config);

  if (config.installerSourceMode === 'download') {
    const trimmedUrl = config.installerDownloadUrl.trim();
    if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/\S*)?$/.test(trimmedUrl)) {
      issues.push({
        id: 'invalid-installer-url',
        severity: 'error',
        field: 'installerDownloadUrl',
        message: 'Base installer download URL must start with http:// or https://.',
        remediation: 'Example: https://atxfiles.netgate.com/mirror/downloads/netgate-installer-v1.2-RELEASE-amd64.iso.gz',
      });
    }
  } else {
    if (!config.installerPath.trim()) {
      issues.push({
        id: 'missing-installer-path',
        severity: 'error',
        field: 'installerPath',
        message: 'Official Netgate Installer image path is required.',
        remediation: 'Provide the local path to netgate-installer-v1.2-RELEASE-amd64.iso or netgate-installer-26.10-BETA-amd64.iso.',
      });
    } else if (
      !config.installerPath.trim().toLowerCase().endsWith('.iso') &&
      !config.installerPath.trim().toLowerCase().endsWith('.iso.gz')
    ) {
      issues.push({
        id: 'non-iso-installer-path',
        severity: 'warning',
        field: 'installerPath',
        message: 'Source installer path does not end with .iso or .iso.gz.',
        remediation: 'Unpack flow expects the official Netgate Installer ISO image (optionally gzip-compressed).',
      });
    }
  }

  if (config.installerSha256.trim() !== '' && !SHA256_REGEX.test(config.installerSha256.trim())) {
    issues.push({
      id: 'invalid-sha256',
      severity: 'error',
      field: 'installerSha256',
      message: 'SHA256 checksum must be exactly 64 hexadecimal characters.',
      remediation: 'Leave blank to skip checksum pinning, or paste the full 64-character digest.',
    });
  }

  if (!VOLUME_LABEL_REGEX.test(config.volumeLabel)) {
    issues.push({
      id: 'invalid-volume-label',
      severity: 'error',
      field: 'volumeLabel',
      message: 'ISO volume label must be 1–32 uppercase letters, digits, or underscores.',
      remediation: 'Example: PFSENSE_CE_OFFLINE_292',
    });
  }

  if (!config.outputDir.trim()) {
    issues.push({
      id: 'missing-output-dir',
      severity: 'error',
      field: 'outputDir',
      message: 'Output directory cannot be empty.',
      remediation: 'Use a relative path such as ./output-media.',
    });
  }

  if (!config.cacheDir.trim()) {
    issues.push({
      id: 'missing-cache-dir',
      severity: 'error',
      field: 'cacheDir',
      message: 'Persistent repo cache directory cannot be empty.',
      remediation: 'Use a path such as ./repo-cache (mounted to /data/cache in Docker).',
    });
  }

  if (config.mirrorMode === 'custom') {
    const trimmed = config.customMirrorUrl.trim();
    if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/\S*)?$/.test(trimmed)) {
      issues.push({
        id: 'invalid-mirror-url',
        severity: 'error',
        field: 'customMirrorUrl',
        message: 'Custom mirror URL must start with http:// or https://.',
        remediation: 'Example: https://pkg00-atx.netgate.com',
      });
    }
  }

  if (config.embedConfigXml && !config.configXmlPath.trim()) {
    issues.push({
      id: 'missing-config-xml',
      severity: 'error',
      field: 'configXmlPath',
      message: 'config.xml path is required when auto-restore embedding is enabled.',
      remediation: 'Disable embedding or supply a path such as ./config.xml.',
    });
  }

  if ((config.mediaFormat === 'memstick' || config.mediaFormat === 'both') && config.memstickSizeMb < size.totalEstimatedMb) {
    issues.push({
      id: 'memstick-too-small',
      severity: 'warning',
      field: 'memstickSizeMb',
      message: `Configured memstick image (${config.memstickSizeMb} MB) is smaller than estimated payload (${size.totalEstimatedMb} MB).`,
      remediation: `Script auto-expands dynamically, or raise memstick size to at least ${Math.ceil((size.totalEstimatedMb + 256) / 256) * 256} MB.`,
    });
  }

  if (spec.usesPkgBase) {
    issues.push({
      id: 'pkgbase-2610-note',
      severity: 'info',
      field: 'version',
      message: '26.10-BETA uses unified FreeBSD pkgbase repositories with netgate-installer-26.10-BETA-amd64.',
      remediation: 'Docker pre-installs zstd/xz/python3 so pkgbase catalogs extract cleanly inside Linux.',
    });
  }

  if (config.version === '26.10-BETA' && config.installerVersion === 'v1.2-RELEASE') {
    issues.push({
      id: 'installer-version-mismatch',
      severity: 'warning',
      field: 'installerVersion',
      message: '26.10-BETA works best with netgate-installer-26.10-BETA-amd64.',
      remediation: 'Switch Official Netgate Installer to 26.10-BETA unless intentionally testing v1.2.',
    });
  }

  if (config.installerSourceMode === 'download') {
    issues.push({
      id: 'auto-download-note',
      severity: 'info',
      field: 'installerDownloadUrl',
      message: 'If Netgate requires a store login for direct installer URLs, mount the downloaded ISO in ./input-isos instead.',
    });
  }

  if (config.hostOs === 'linux' && (config.mediaFormat === 'memstick' || config.mediaFormat === 'both')) {
    issues.push({
      id: 'linux-memstick-tooling',
      severity: 'info',
      field: 'hostOs',
      message: 'Docker builds include xorriso, squashfs-tools, mtools, dosfstools, gdisk, zstd, rsync, and python3.',
    });
  }

  if (config.consoleMode === 'serial') {
    issues.push({
      id: 'serial-only-notice',
      severity: 'info',
      field: 'consoleMode',
      message: `Serial-only mode routes bootloader and kernel exclusively to ${config.comPort} at ${config.baudRate} 8N1.`,
      remediation: 'Switch to Both if you may also attach a monitor or IPMI KVM console during recovery.',
    });
  }

  if (config.signatureMode === 'local-resign') {
    issues.push({
      id: 'local-resign-note',
      severity: 'warning',
      field: 'signatureMode',
      message: 'Local re-signing requires your own RSA keypair (repo.key / repo.pub) on the build host.',
      remediation: 'Prefer preserving Netgate\'s official pubkey unless building privately signed repos.',
    });
  }

  if (config.fullRepoMirror) {
    issues.push({
      id: 'full-repo-mirror-note',
      severity: 'info',
      field: 'fullRepoMirror',
      message: 'Full repository mirroring caches all packages in ./repo-cache (~1.3–1.9 GB) across rebuilds.',
    });
  }

  if (!size.fitsDvd4700Mb) {
    issues.push({
      id: 'exceeds-dvd',
      severity: 'warning',
      field: 'fullRepoMirror',
      message: `Estimated image (${size.totalEstimatedMb} MB) exceeds standard 4.7 GB DVD capacity.`,
      remediation: 'Flash to an 8 GB+ USB memstick.',
    });
  }

  return issues;
}

export function formatMb(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb} MB`;
}
