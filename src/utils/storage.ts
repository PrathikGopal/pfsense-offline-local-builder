import { BUILT_IN_PRESETS, DEFAULT_CONFIG } from '../data/catalog';
import type {
  BuildConfig,
  BuildPreset,
  InstallerSourceMode,
  NetgateInstallerVersion,
  PfSenseVersion,
} from '../types/builder';

const STORAGE_KEY = 'pfsense-offline-builder:presets:v3';
const LAST_CONFIG_KEY = 'pfsense-offline-builder:last-config:v3';

const VALID_VERSIONS = new Set<PfSenseVersion>([
  '2.9.2-RELEASE',
  '26.10-BETA',
  '2.8.1-RELEASE',
  '2.8.0-RELEASE',
  '2.7.2-RELEASE',
]);

const VALID_INSTALLERS = new Set<NetgateInstallerVersion>([
  'v1.2-RELEASE',
  '26.10-BETA',
  'custom',
]);

const VALID_SOURCE_MODES = new Set<InstallerSourceMode>(['local', 'download']);

export function mergeWithDefaultConfig(partial: Partial<BuildConfig>): BuildConfig {
  const version =
    partial.version && VALID_VERSIONS.has(partial.version)
      ? partial.version
      : DEFAULT_CONFIG.version;
  const installerVersion =
    partial.installerVersion && VALID_INSTALLERS.has(partial.installerVersion)
      ? partial.installerVersion
      : DEFAULT_CONFIG.installerVersion;
  const installerSourceMode =
    partial.installerSourceMode && VALID_SOURCE_MODES.has(partial.installerSourceMode)
      ? partial.installerSourceMode
      : DEFAULT_CONFIG.installerSourceMode;

  return {
    ...DEFAULT_CONFIG,
    ...partial,
    version,
    installerVersion,
    installerSourceMode,
    cacheDir: typeof partial.cacheDir === 'string' && partial.cacheDir.trim()
      ? partial.cacheDir
      : DEFAULT_CONFIG.cacheDir,
    installerDownloadUrl:
      typeof partial.installerDownloadUrl === 'string'
        ? partial.installerDownloadUrl
        : DEFAULT_CONFIG.installerDownloadUrl,
    fullRepoMirror:
      typeof partial.fullRepoMirror === 'boolean'
        ? partial.fullRepoMirror
        : DEFAULT_CONFIG.fullRepoMirror,
  };
}

export function loadUserPresets(): BuildPreset[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is BuildPreset =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          item.config &&
          typeof item.config === 'object'
      )
      .map((item) => ({
        ...item,
        builtIn: false,
        config: mergeWithDefaultConfig(item.config),
      }));
  } catch {
    return [];
  }
}

export function saveUserPresets(presets: BuildPreset[]): void {
  try {
    const sanitized = presets.filter((p) => !p.builtIn);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota / privacy mode errors gracefully
  }
}

export function getAllPresets(userPresets: BuildPreset[]): BuildPreset[] {
  return [...userPresets, ...BUILT_IN_PRESETS];
}

export function loadLastConfig(): BuildConfig {
  try {
    const raw = window.localStorage.getItem(LAST_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_CONFIG };
    return mergeWithDefaultConfig(parsed as Partial<BuildConfig>);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveLastConfig(config: BuildConfig): void {
  try {
    window.localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors gracefully
  }
}
