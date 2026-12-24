import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DEFAULT_CONFIG } from '../data/catalog';
import {
  generateAllArtifacts,
  generateBuildScript,
  generateBundleScript,
  generateCliPreview,
  generateLoaderConf,
  generateOfflineHookSh,
  generatePfSenseRepoConf,
  shellQuote,
} from './generator';
import { estimateMediaSize, validateConfig } from './validation';

test('shellQuote safely escapes single quotes', () => {
  assert.equal(shellQuote('simple'), "'simple'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
  assert.equal(shellQuote('$(rm -rf /)'), "'$(rm -rf /)'");
});

test('validateConfig passes cleanly with zero errors on default 2.9.2-RELEASE and 26.10-BETA configs', () => {
  assert.equal(DEFAULT_CONFIG.version, '2.9.2-RELEASE');
  const defaultErrors = validateConfig(DEFAULT_CONFIG).filter((i) => i.severity === 'error');
  assert.equal(defaultErrors.length, 0);

  const betaErrors = validateConfig({
    ...DEFAULT_CONFIG,
    version: '26.10-BETA',
    installerVersion: '26.10-BETA',
    installerSourceMode: 'download',
    installerDownloadUrl: 'https://atxfiles.netgate.com/mirror/downloads/netgate-installer-26.10-BETA-amd64.iso.gz',
  }).filter((i) => i.severity === 'error');
  assert.equal(betaErrors.length, 0);
});

test('validateConfig catches invalid SHA256, volume label, mirror URL, download URL, cacheDir, and missing config.xml', () => {
  const issues = validateConfig({
    ...DEFAULT_CONFIG,
    installerSourceMode: 'download',
    installerDownloadUrl: 'ftp://bad.example/netgate.iso',
    cacheDir: '',
    installerSha256: 'abc123',
    volumeLabel: 'bad label!',
    mirrorMode: 'custom',
    customMirrorUrl: 'ftp://invalid.example',
    embedConfigXml: true,
    configXmlPath: '',
  });
  const ids = new Set(issues.filter((i) => i.severity === 'error').map((i) => i.id));
  assert.ok(ids.has('invalid-sha256'));
  assert.ok(ids.has('invalid-volume-label'));
  assert.ok(ids.has('invalid-mirror-url'));
  assert.ok(ids.has('invalid-installer-url'));
  assert.ok(ids.has('missing-cache-dir'));
  assert.ok(ids.has('missing-config-xml'));
});

test('estimateMediaSize scales up for full repo mirror and debug symbols', () => {
  const baseOnly = estimateMediaSize({
    ...DEFAULT_CONFIG,
    fullRepoMirror: false,
    includeBaseDebug: false,
  });
  const fullMirror = estimateMediaSize({
    ...DEFAULT_CONFIG,
    fullRepoMirror: true,
    includeBaseDebug: true,
  });
  assert.ok(fullMirror.totalEstimatedMb > baseOnly.totalEstimatedMb + 500);
});

test('generateLoaderConf handles vga, serial, and both console modes accurately', () => {
  const vga = generateLoaderConf({ ...DEFAULT_CONFIG, consoleMode: 'vga' });
  assert.match(vga, /console="vidconsole,efi"/);
  assert.match(vga, /boot_multicons="NO"/);
  assert.match(vga, /boot_serial="NO"/);

  const serial = generateLoaderConf({
    ...DEFAULT_CONFIG,
    consoleMode: 'serial',
    baudRate: '57600',
    comPort: '0x2f8',
  });
  assert.match(serial, /console="comconsole"/);
  assert.match(serial, /boot_serial="YES"/);
  assert.match(serial, /comconsole_speed="57600"/);
  assert.match(serial, /comconsole_port="0x2f8"/);
  assert.match(serial, /hint\.uart\.1\.flags="0x10"/);

  const dualVgaFirst = generateLoaderConf({
    ...DEFAULT_CONFIG,
    consoleMode: 'both',
    primaryConsole: 'vga',
    baudRate: '115200',
  });
  assert.match(dualVgaFirst, /boot_multicons="YES"/);
  assert.match(dualVgaFirst, /boot_serial="NO"/);
  assert.match(dualVgaFirst, /console="vidconsole,comconsole"/);
});

test('generatePfSenseRepoConf switches between file:// and loopback HTTP and supports 2.9.2 and 26.10-BETA pkgbase', () => {
  const fileConf = generatePfSenseRepoConf({ ...DEFAULT_CONFIG, patchStrategy: 'file-repo' });
  assert.match(fileConf, /FreeBSD: \{ enabled: no \}/);
  assert.match(fileConf, /file:\/\/\/offline-repo\/pfSense_v2_9_2_amd64-core/);
  assert.match(fileConf, /mirror_type: "none"/);

  const betaConf = generatePfSenseRepoConf({
    ...DEFAULT_CONFIG,
    version: '26.10-BETA',
    installerVersion: '26.10-BETA',
    patchStrategy: 'loopback-http',
    signatureMode: 'local-resign',
  });
  assert.match(betaConf, /http:\/\/127\.0\.0\.1:18080\/offline-repo\/pfSense_v26_10_amd64-core/);
  assert.match(betaConf, /signature_type: "fingerprints"/);
});

test('generateBuildScript omits optional packages prompt and supports 2.9.2-RELEASE, 26.10-BETA, auto-download, zstd, and cache dir', () => {
  const linux = generateBuildScript({ ...DEFAULT_CONFIG, hostOs: 'linux', mediaFormat: 'both' });
  assert.match(linux, /#!\/usr\/bin\/env bash/);
  assert.match(linux, /xorriso -as mkisofs/);
  assert.match(linux, /2\.9\.2-RELEASE/);
  assert.match(linux, /netgate-installer-v1\.2-RELEASE-amd64/);
  assert.match(linux, /netgate-installer-26\.10-BETA-amd64/);
  assert.match(linux, /--installer-url/);
  assert.match(linux, /--cache-dir/);
  assert.match(linux, /--config-xml/);
  assert.match(linux, /prepare_source_iso/);
  assert.match(linux, /zstd/);
  assert.match(linux, /rsync/);
  assert.match(linux, /--full-mirror/);
  assert.match(linux, /atxfiles\.netgate\.com\/mirror\/downloads\/netgate-installer-v1\.2-RELEASE-amd64\.iso\.gz/);
  assert.match(linux, /atxfiles\.netgate\.com\/mirror\/downloads\/netgate-installer-26\.10-BETA-amd64\.iso\.gz/);
  assert.ok(!/laserbirdx|inspired by|trademark|rubicon/i.test(linux));
  assert.ok(!linux.includes('Optional pfSense packages'));
  assert.match(linux, /\*\.img\.gz\)/);
  assert.match(linux, /\*\.img\)/);
  assert.match(linux, /tsk_recover/);
  assert.match(linux, /mmls/);
  assert.match(linux, /\$sha_cmd pfSense-\*-offline-\* > SHA256SUMS/);

  const freebsd = generateBuildScript({ ...DEFAULT_CONFIG, hostOs: 'freebsd', mediaFormat: 'memstick' });
  assert.match(freebsd, /#!\/bin\/sh/);
  assert.match(freebsd, /makefs -t ffs/);
  assert.match(freebsd, /mkimg -s gpt/);
});

test('generateBundleScript embeds all 6 artifacts with executable permissions', () => {
  const artifacts = generateAllArtifacts(DEFAULT_CONFIG);
  assert.equal(artifacts.length, 6);
  const bundle = generateBundleScript(DEFAULT_CONFIG, artifacts);
  for (const file of artifacts) {
    assert.ok(bundle.includes(`"\${OUT_DIR}/${file.filename}"`), `Bundle missing ${file.filename}`);
  }
  assert.match(bundle, /chmod \+x "\$\{OUT_DIR\}\/build-offline-pfsense\.sh"/);
  assert.match(bundle, /chmod \+x "\$\{OUT_DIR\}\/resolve_pkg_deps\.py"/);
});

test('generateCliPreview shows interactive command by default and flags in non-interactive mode', () => {
  const interactiveCli = generateCliPreview(DEFAULT_CONFIG);
  assert.equal(interactiveCli, 'chmod +x build-offline-pfsense.sh && ./build-offline-pfsense.sh');

  const downloadCli = generateCliPreview({
    ...DEFAULT_CONFIG,
    interactivePrompts: false,
    installerSourceMode: 'download',
    consoleMode: 'vga',
    version: '26.10-BETA',
    installerVersion: '26.10-BETA',
    installerDownloadUrl: 'https://atxfiles.netgate.com/mirror/downloads/netgate-installer-26.10-BETA-amd64.iso.gz',
  });
  assert.ok(downloadCli.includes('--non-interactive'));
  assert.ok(downloadCli.includes('--installer 26.10-BETA'));
  assert.ok(downloadCli.includes('--installer-url'));
  assert.ok(downloadCli.includes('--cache-dir'));
  assert.ok(downloadCli.includes('--full-mirror'));
  assert.ok(!downloadCli.includes('-b '));

  const serialCli = generateCliPreview({
    ...DEFAULT_CONFIG,
    interactivePrompts: false,
    consoleMode: 'both',
    baudRate: '38400',
  });
  assert.ok(serialCli.includes('-b 38400'));
});

test('generated build scripts and hooks pass shell syntax validation (bash -n / sh -n)', () => {
  const linuxScript = generateBuildScript({ ...DEFAULT_CONFIG, hostOs: 'linux', mediaFormat: 'both' });
  const bashCheck = spawnSync('bash', ['-n'], { input: linuxScript, encoding: 'utf8' });
  assert.equal(bashCheck.status, 0, `Linux script bash -n failed: ${bashCheck.stderr}`);

  const betaScript = generateBuildScript({
    ...DEFAULT_CONFIG,
    hostOs: 'linux',
    version: '26.10-BETA',
    installerVersion: '26.10-BETA',
    mediaFormat: 'both',
    consoleMode: 'serial',
    embedConfigXml: true,
    patchStrategy: 'loopback-http',
    signatureMode: 'local-resign',
  });
  const betaCheck = spawnSync('bash', ['-n'], { input: betaScript, encoding: 'utf8' });
  assert.equal(betaCheck.status, 0, `26.10-BETA script bash -n failed: ${betaCheck.stderr}`);

  const freebsdScript = generateBuildScript({ ...DEFAULT_CONFIG, hostOs: 'freebsd', mediaFormat: 'both' });
  const shCheck = spawnSync('sh', ['-n'], { input: freebsdScript, encoding: 'utf8' });
  assert.equal(shCheck.status, 0, `FreeBSD script sh -n failed: ${shCheck.stderr}`);

  const hookScript = generateOfflineHookSh({ ...DEFAULT_CONFIG, consoleMode: 'both', patchStrategy: 'loopback-http' });
  const hookCheck = spawnSync('sh', ['-n'], { input: hookScript, encoding: 'utf8' });
  assert.equal(hookCheck.status, 0, `offline-hook.sh sh -n failed: ${hookCheck.stderr}`);
});
