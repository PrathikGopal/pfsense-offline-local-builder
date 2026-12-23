import type {
  BuildConfig,
  BuildPreset,
  ComPort,
  PfSenseVersion,
  ReleaseSpec,
} from '../types/builder';

export const RELEASE_SPECS: Record<PfSenseVersion, ReleaseSpec> = {
  '2.9.2-RELEASE': {
    id: '2.9.2-RELEASE',
    label: 'pfSense CE 2.9.2-RELEASE',
    freebsdBase: 'FreeBSD 15 (amd64)',
    repoSlug: 'pfSense_v2_9_2_amd64',
    coreRepoPath: 'pfSense_v2_9_2_amd64-core',
    mainRepoPath: 'pfSense_v2_9_2_amd64-pfSense_v2_9_2',
    defaultInstaller: 'v1.2-RELEASE',
    estimatedInstallerMb: 430,
    estimatedCoreMb: 600,
    estimatedMainBaseMb: 710,
    isLegacyFullIso: false,
    notes: 'Latest pfSense CE release (PHP 8.5 / nginx 1.30 / acpi_spmc fix). Uses Netgate Installer v1.2+.',
  },
  '26.10-BETA': {
    id: '26.10-BETA',
    label: 'pfSense 26.10-BETA (Unified pkgbase)',
    freebsdBase: 'FreeBSD 15/pkgbase (amd64)',
    repoSlug: 'pfSense_v26_10_amd64',
    coreRepoPath: 'pfSense_v26_10_amd64-core',
    mainRepoPath: 'pfSense_v26_10_amd64-pfSense_v26_10',
    defaultInstaller: '26.10-BETA',
    estimatedInstallerMb: 460,
    estimatedCoreMb: 650,
    estimatedMainBaseMb: 740,
    isLegacyFullIso: false,
    usesPkgBase: true,
    notes: 'Unified pfSense release built on FreeBSD pkgbase with netgate-installer-26.10-BETA-amd64.',
  },
  '2.8.1-RELEASE': {
    id: '2.8.1-RELEASE',
    label: 'pfSense CE 2.8.1-RELEASE',
    freebsdBase: 'FreeBSD 15.0-CURRENT (amd64)',
    repoSlug: 'pfSense_v2_8_1_amd64',
    coreRepoPath: 'pfSense_v2_8_1_amd64-core',
    mainRepoPath: 'pfSense_v2_8_1_amd64-pfSense_v2_8_1',
    defaultInstaller: 'v1.2-RELEASE',
    estimatedInstallerMb: 420,
    estimatedCoreMb: 580,
    estimatedMainBaseMb: 690,
    isLegacyFullIso: false,
    notes: 'Uses netgate-installer-v1.2-RELEASE-amd64 with full mirrored core + main repositories.',
  },
  '2.8.0-RELEASE': {
    id: '2.8.0-RELEASE',
    label: 'pfSense CE 2.8.0-RELEASE',
    freebsdBase: 'FreeBSD 15.0-CURRENT (amd64)',
    repoSlug: 'pfSense_v2_8_0_amd64',
    coreRepoPath: 'pfSense_v2_8_0_amd64-core',
    mainRepoPath: 'pfSense_v2_8_0_amd64-pfSense_v2_8_0',
    defaultInstaller: 'v1.2-RELEASE',
    estimatedInstallerMb: 420,
    estimatedCoreMb: 560,
    estimatedMainBaseMb: 660,
    isLegacyFullIso: false,
    notes: 'First CE branch shipped exclusively via the network Netgate Installer.',
  },
  '2.7.2-RELEASE': {
    id: '2.7.2-RELEASE',
    label: 'pfSense CE 2.7.2-RELEASE',
    freebsdBase: 'FreeBSD 14.0-CURRENT (amd64)',
    repoSlug: 'pfSense_v2_7_2_amd64',
    coreRepoPath: 'pfSense_v2_7_2_amd64-core',
    mainRepoPath: 'pfSense_v2_7_2_amd64-pfSense_v2_7_2',
    defaultInstaller: 'v1.2-RELEASE',
    estimatedInstallerMb: 400,
    estimatedCoreMb: 510,
    estimatedMainBaseMb: 590,
    isLegacyFullIso: true,
    notes: 'Legacy release; repackaging via Netgate Installer provides unified console and offline repo overrides.',
  },
};

export const INSTALLER_FILENAMES: Record<'v1.2-RELEASE' | '26.10-BETA', string> = {
  'v1.2-RELEASE': 'netgate-installer-v1.2-RELEASE-amd64.iso',
  '26.10-BETA': 'netgate-installer-26.10-BETA-amd64.iso',
};

export const INSTALLER_DOWNLOAD_URLS: Record<'v1.2-RELEASE' | '26.10-BETA', string> = {
  'v1.2-RELEASE': 'https://atxfiles.netgate.com/mirror/downloads/netgate-installer-v1.2-RELEASE-amd64.iso.gz',
  '26.10-BETA': 'https://atxfiles.netgate.com/mirror/downloads/netgate-installer-26.10-BETA-amd64.iso.gz',
};

export function getInstallerSpecForVersion(version: PfSenseVersion): {
  installerVersion: 'v1.2-RELEASE' | '26.10-BETA';
  filename: string;
  downloadUrl: string;
} {
  const installerVersion = RELEASE_SPECS[version].defaultInstaller;
  return {
    installerVersion,
    filename: INSTALLER_FILENAMES[installerVersion],
    downloadUrl: INSTALLER_DOWNLOAD_URLS[installerVersion],
  };
}

export function getInstallerCandidateFilenames(
  installerVersion: 'v1.2-RELEASE' | '26.10-BETA' | 'custom'
): string[] {
  const target = installerVersion === '26.10-BETA' ? '26.10-BETA' : 'v1.2-RELEASE';
  return [
    `netgate-installer-${target}-amd64.iso`,
    `netgate-installer-${target}-amd64.img`,
    `netgate-installer-${target}-amd64.iso.gz`,
    `netgate-installer-${target}-amd64.img.gz`,
  ];
}

export const COM_PORT_LABELS: Record<ComPort, { label: string; unit: string; uart: string }> = {
  '0x3f8': { label: 'COM1 (0x3f8)', unit: 'ttyu0', uart: 'uart0' },
  '0x2f8': { label: 'COM2 (0x2f8)', unit: 'ttyu1', uart: 'uart1' },
  '0x3e8': { label: 'COM3 (0x3e8)', unit: 'ttyu2', uart: 'uart2' },
  '0x2e8': { label: 'COM4 (0x2e8)', unit: 'ttyu3', uart: 'uart3' },
};

export const DEFAULT_CONFIG: BuildConfig = {
  version: '2.9.2-RELEASE',
  installerVersion: 'v1.2-RELEASE',
  installerSourceMode: 'download',
  installerPath: './netgate-installer-v1.2-RELEASE-amd64.iso',
  installerDownloadUrl: INSTALLER_DOWNLOAD_URLS['v1.2-RELEASE'],
  installerSha256: '',
  mediaFormat: 'both',
  consoleMode: 'both',
  primaryConsole: 'serial',
  baudRate: '115200',
  comPort: '0x3f8',
  hostOs: 'linux',
  mirrorMode: 'srv',
  customMirrorUrl: 'https://pkg00-atx.netgate.com',
  signatureMode: 'netgate-pubkey',
  patchStrategy: 'file-repo',
  fullRepoMirror: true,
  includeBaseDebug: false,
  embedConfigXml: false,
  configXmlPath: './config.xml',
  volumeLabel: 'PFSENSE_CE_OFFLINE_292',
  outputDir: './output-media',
  cacheDir: './repo-cache',
  memstickSizeMb: 3072,
  persistConsoleOnTarget: true,
  enableOnlineFallback: false,
  interactivePrompts: true,
  standaloneSingleFile: true,
};

export const BUILT_IN_PRESETS: BuildPreset[] = [
  {
    id: 'builtin-292-dual',
    name: 'pfSense CE 2.9.2 Dual-Console (Default)',
    description: 'Full offline mirror of pfSense CE 2.9.2 ISO and USB memstick with simultaneous VGA and 115200 serial.',
    builtIn: true,
    updatedAt: '2026-12-23T00:00:00Z',
    config: { ...DEFAULT_CONFIG },
  },
  {
    id: 'builtin-2610-beta-dual',
    name: 'pfSense 26.10-BETA Unified (pkgbase)',
    description: 'Builds offline media from netgate-installer-26.10-BETA-amd64 with dual VGA + serial console.',
    builtIn: true,
    updatedAt: '2026-12-23T00:00:00Z',
    config: {
      ...DEFAULT_CONFIG,
      version: '26.10-BETA',
      installerVersion: '26.10-BETA',
      installerPath: './netgate-installer-26.10-BETA-amd64.iso',
      installerDownloadUrl: INSTALLER_DOWNLOAD_URLS['26.10-BETA'],
      mediaFormat: 'both',
      consoleMode: 'both',
      primaryConsole: 'serial',
      volumeLabel: 'PFSENSE_2610_OFFLINE',
      memstickSizeMb: 4096,
    },
  },
  {
    id: 'builtin-292-serial-memstick',
    name: 'CE 2.9.2 Headless Serial Memstick',
    description: 'Serial-only COM1 (0x3f8) USB memstick image with full mirrored repository for rack appliances.',
    builtIn: true,
    updatedAt: '2026-12-23T00:00:00Z',
    config: {
      ...DEFAULT_CONFIG,
      consoleMode: 'serial',
      primaryConsole: 'serial',
      mediaFormat: 'memstick',
      volumeLabel: 'PFSENSE_292_SERIAL',
    },
  },
  {
    id: 'builtin-292-vga-iso',
    name: 'CE 2.9.2 Hypervisor VGA ISO',
    description: 'Proxmox/ESXi/VMware offline ISO with VGA/UEFI GOP console and full local repo mirror.',
    builtIn: true,
    updatedAt: '2026-12-23T00:00:00Z',
    config: {
      ...DEFAULT_CONFIG,
      consoleMode: 'vga',
      mediaFormat: 'iso',
      volumeLabel: 'PFSENSE_292_VGA_ISO',
    },
  },
  {
    id: 'builtin-freebsd-native',
    name: 'Native FreeBSD Host Build (2.9.2)',
    description: 'Uses makefs and mkimg natively on FreeBSD to emit both hybrid ISO and GPT memstick.',
    builtIn: true,
    updatedAt: '2026-12-23T00:00:00Z',
    config: {
      ...DEFAULT_CONFIG,
      hostOs: 'freebsd',
      mediaFormat: 'both',
      consoleMode: 'both',
      primaryConsole: 'vga',
      embedConfigXml: true,
      volumeLabel: 'PFSENSE_292_FBSD',
    },
  },
];
