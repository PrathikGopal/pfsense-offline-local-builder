// server.ts
import express from "express";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

// src/data/catalog.ts
var RELEASE_SPECS = {
  "2.9.2-RELEASE": {
    id: "2.9.2-RELEASE",
    label: "pfSense CE 2.9.2-RELEASE",
    freebsdBase: "FreeBSD 15 (amd64)",
    repoSlug: "pfSense_v2_9_2_amd64",
    coreRepoPath: "pfSense_v2_9_2_amd64-core",
    mainRepoPath: "pfSense_v2_9_2_amd64-pfSense_v2_9_2",
    defaultInstaller: "v1.2-RELEASE",
    estimatedInstallerMb: 430,
    estimatedCoreMb: 600,
    estimatedMainBaseMb: 710,
    isLegacyFullIso: false,
    notes: "Latest pfSense CE release (PHP 8.5 / nginx 1.30 / acpi_spmc fix). Uses Netgate Installer v1.2+."
  },
  "26.10-BETA": {
    id: "26.10-BETA",
    label: "pfSense 26.10-BETA (Unified pkgbase)",
    freebsdBase: "FreeBSD 15/pkgbase (amd64)",
    repoSlug: "pfSense_v26_10_amd64",
    coreRepoPath: "pfSense_v26_10_amd64-core",
    mainRepoPath: "pfSense_v26_10_amd64-pfSense_v26_10",
    defaultInstaller: "26.10-BETA",
    estimatedInstallerMb: 460,
    estimatedCoreMb: 650,
    estimatedMainBaseMb: 740,
    isLegacyFullIso: false,
    usesPkgBase: true,
    notes: "Unified pfSense release built on FreeBSD pkgbase with netgate-installer-26.10-BETA-amd64."
  },
  "2.8.1-RELEASE": {
    id: "2.8.1-RELEASE",
    label: "pfSense CE 2.8.1-RELEASE",
    freebsdBase: "FreeBSD 15.0-CURRENT (amd64)",
    repoSlug: "pfSense_v2_8_1_amd64",
    coreRepoPath: "pfSense_v2_8_1_amd64-core",
    mainRepoPath: "pfSense_v2_8_1_amd64-pfSense_v2_8_1",
    defaultInstaller: "v1.2-RELEASE",
    estimatedInstallerMb: 420,
    estimatedCoreMb: 580,
    estimatedMainBaseMb: 690,
    isLegacyFullIso: false,
    notes: "Uses netgate-installer-v1.2-RELEASE-amd64 with full mirrored core + main repositories."
  },
  "2.8.0-RELEASE": {
    id: "2.8.0-RELEASE",
    label: "pfSense CE 2.8.0-RELEASE",
    freebsdBase: "FreeBSD 15.0-CURRENT (amd64)",
    repoSlug: "pfSense_v2_8_0_amd64",
    coreRepoPath: "pfSense_v2_8_0_amd64-core",
    mainRepoPath: "pfSense_v2_8_0_amd64-pfSense_v2_8_0",
    defaultInstaller: "v1.2-RELEASE",
    estimatedInstallerMb: 420,
    estimatedCoreMb: 560,
    estimatedMainBaseMb: 660,
    isLegacyFullIso: false,
    notes: "First CE branch shipped exclusively via the network Netgate Installer."
  },
  "2.7.2-RELEASE": {
    id: "2.7.2-RELEASE",
    label: "pfSense CE 2.7.2-RELEASE",
    freebsdBase: "FreeBSD 14.0-CURRENT (amd64)",
    repoSlug: "pfSense_v2_7_2_amd64",
    coreRepoPath: "pfSense_v2_7_2_amd64-core",
    mainRepoPath: "pfSense_v2_7_2_amd64-pfSense_v2_7_2",
    defaultInstaller: "v1.2-RELEASE",
    estimatedInstallerMb: 400,
    estimatedCoreMb: 510,
    estimatedMainBaseMb: 590,
    isLegacyFullIso: true,
    notes: "Legacy release; repackaging via Netgate Installer provides unified console and offline repo overrides."
  }
};
var INSTALLER_FILENAMES = {
  "v1.2-RELEASE": "netgate-installer-v1.2-RELEASE-amd64.iso",
  "26.10-BETA": "netgate-installer-26.10-BETA-amd64.iso"
};
var INSTALLER_DOWNLOAD_URLS = {
  "v1.2-RELEASE": "https://atxfiles.netgate.com/mirror/downloads/netgate-installer-v1.2-RELEASE-amd64.iso.gz",
  "26.10-BETA": "https://atxfiles.netgate.com/mirror/downloads/netgate-installer-26.10-BETA-amd64.iso.gz"
};
function getInstallerSpecForVersion(version) {
  const installerVersion = RELEASE_SPECS[version].defaultInstaller;
  return {
    installerVersion,
    filename: INSTALLER_FILENAMES[installerVersion],
    downloadUrl: INSTALLER_DOWNLOAD_URLS[installerVersion]
  };
}
function getInstallerCandidateFilenames(installerVersion) {
  const target = installerVersion === "26.10-BETA" ? "26.10-BETA" : "v1.2-RELEASE";
  return [
    `netgate-installer-${target}-amd64.iso`,
    `netgate-installer-${target}-amd64.img`,
    `netgate-installer-${target}-amd64.iso.gz`,
    `netgate-installer-${target}-amd64.img.gz`
  ];
}
var DEFAULT_CONFIG = {
  version: "2.9.2-RELEASE",
  installerVersion: "v1.2-RELEASE",
  installerSourceMode: "download",
  installerPath: "./netgate-installer-v1.2-RELEASE-amd64.iso",
  installerDownloadUrl: INSTALLER_DOWNLOAD_URLS["v1.2-RELEASE"],
  installerSha256: "",
  mediaFormat: "both",
  consoleMode: "both",
  primaryConsole: "serial",
  baudRate: "115200",
  comPort: "0x3f8",
  hostOs: "linux",
  mirrorMode: "srv",
  customMirrorUrl: "https://pkg00-atx.netgate.com",
  signatureMode: "netgate-pubkey",
  patchStrategy: "file-repo",
  fullRepoMirror: true,
  includeBaseDebug: false,
  embedConfigXml: false,
  configXmlPath: "./config.xml",
  volumeLabel: "PFSENSE_CE_OFFLINE_292",
  outputDir: "./output-media",
  cacheDir: "./repo-cache",
  memstickSizeMb: 3072,
  persistConsoleOnTarget: true,
  enableOnlineFallback: false,
  interactivePrompts: true,
  standaloneSingleFile: true
};
var BUILT_IN_PRESETS = [
  {
    id: "builtin-292-dual",
    name: "pfSense CE 2.9.2 Dual-Console (Default)",
    description: "Full offline mirror of pfSense CE 2.9.2 ISO and USB memstick with simultaneous VGA and 115200 serial.",
    builtIn: true,
    updatedAt: "2026-12-23T00:00:00Z",
    config: { ...DEFAULT_CONFIG }
  },
  {
    id: "builtin-2610-beta-dual",
    name: "pfSense 26.10-BETA Unified (pkgbase)",
    description: "Builds offline media from netgate-installer-26.10-BETA-amd64 with dual VGA + serial console.",
    builtIn: true,
    updatedAt: "2026-12-23T00:00:00Z",
    config: {
      ...DEFAULT_CONFIG,
      version: "26.10-BETA",
      installerVersion: "26.10-BETA",
      installerPath: "./netgate-installer-26.10-BETA-amd64.iso",
      installerDownloadUrl: INSTALLER_DOWNLOAD_URLS["26.10-BETA"],
      mediaFormat: "both",
      consoleMode: "both",
      primaryConsole: "serial",
      volumeLabel: "PFSENSE_2610_OFFLINE",
      memstickSizeMb: 4096
    }
  },
  {
    id: "builtin-292-serial-memstick",
    name: "CE 2.9.2 Headless Serial Memstick",
    description: "Serial-only COM1 (0x3f8) USB memstick image with full mirrored repository for rack appliances.",
    builtIn: true,
    updatedAt: "2026-12-23T00:00:00Z",
    config: {
      ...DEFAULT_CONFIG,
      consoleMode: "serial",
      primaryConsole: "serial",
      mediaFormat: "memstick",
      volumeLabel: "PFSENSE_292_SERIAL"
    }
  },
  {
    id: "builtin-292-vga-iso",
    name: "CE 2.9.2 Hypervisor VGA ISO",
    description: "Proxmox/ESXi/VMware offline ISO with VGA/UEFI GOP console and full local repo mirror.",
    builtIn: true,
    updatedAt: "2026-12-23T00:00:00Z",
    config: {
      ...DEFAULT_CONFIG,
      consoleMode: "vga",
      mediaFormat: "iso",
      volumeLabel: "PFSENSE_292_VGA_ISO"
    }
  },
  {
    id: "builtin-freebsd-native",
    name: "Native FreeBSD Host Build (2.9.2)",
    description: "Uses makefs and mkimg natively on FreeBSD to emit both hybrid ISO and GPT memstick.",
    builtIn: true,
    updatedAt: "2026-12-23T00:00:00Z",
    config: {
      ...DEFAULT_CONFIG,
      hostOs: "freebsd",
      mediaFormat: "both",
      consoleMode: "both",
      primaryConsole: "vga",
      embedConfigXml: true,
      volumeLabel: "PFSENSE_292_FBSD"
    }
  }
];

// src/utils/generator.ts
function shellQuote(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
function generateResolverPython(config) {
  const spec = RELEASE_SPECS[config.version];
  return `#!/usr/bin/env python3
"""
resolve_pkg_deps.py \u2014 Stdlib-only FreeBSD pkg / pkgbase repository resolver for Linux & FreeBSD.
Supports full repository mirroring (recommended so pkg never misses undeclared deps) and
transitive base-only closure resolution across both classic pkg (.txz) and
FreeBSD pkgbase (zstd-compressed .pkg) catalogs, plus SHA256 digest checks.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tarfile
from collections import deque
from pathlib import Path
from typing import Dict, List, Set

DEFAULT_CORE_SEEDS = [
    "pfSense-base",
    "pfSense-kernel-pfSense",
    "pfSense-boot",
]

DEFAULT_MAIN_SEEDS = [
    "pfSense",
    "pfSense-default-config",
    "pfSense-repo",
    "pfSense-rc",
]

DEBUG_SEEDS = [
    "pfSense-kernel-pfSense-debug",
]

RELEASE_TAG = "${spec.id}"


def read_packagesite_yaml(archive_path: Path) -> Dict[str, dict]:
    """Extract packagesite.yaml from a .pkg (zstd/xz tar) or .txz archive on Linux or FreeBSD."""
    if not archive_path.exists():
        raise FileNotFoundError(f"Catalog archive not found: {archive_path}")

    raw_bytes: bytes | None = None
    try:
        with tarfile.open(archive_path, mode="r:*") as tf:
            member = tf.getmember("packagesite.yaml")
            extracted = tf.extractfile(member)
            if extracted is not None:
                raw_bytes = extracted.read()
    except (tarfile.TarError, OSError, EOFError):
        raw_bytes = None

    if raw_bytes is None:
        # Handle zstd-compressed FreeBSD .pkg / pkgbase archives inside Linux Docker
        if shutil.which("zstd"):
            zstd_proc = subprocess.run(
                ["zstd", "-dc", str(archive_path)],
                check=False,
                capture_output=True,
            )
            if zstd_proc.returncode == 0 and zstd_proc.stdout:
                with tarfile.open(fileobj=io.BytesIO(zstd_proc.stdout), mode="r:*") as tf:
                    member = tf.getmember("packagesite.yaml")
                    extracted = tf.extractfile(member)
                    if extracted is not None:
                        raw_bytes = extracted.read()

    if raw_bytes is None:
        proc = subprocess.run(
            ["tar", "-xOf", str(archive_path), "packagesite.yaml"],
            check=True,
            capture_output=True,
        )
        raw_bytes = proc.stdout

    catalog: Dict[str, dict] = {}
    for line in raw_bytes.decode("utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        entry = json.loads(line)
        name = entry.get("name")
        if name:
            catalog[name] = entry
    return catalog


def select_all_packages(catalog: Dict[str, dict], include_debug: bool) -> List[dict]:
    """Mirror the entire repository catalog to avoid missing offline dependencies."""
    selected: List[dict] = []
    for entry in catalog.values():
        name = entry.get("name", "")
        if not include_debug and name.endswith("-debug"):
            continue
        path = entry.get("path")
        if not path:
            continue
        selected.append(
            {
                "name": name,
                "version": entry.get("version", ""),
                "path": path,
                "sum": entry.get("sum", ""),
                "pkgsize": int(entry.get("pkgsize", 0)),
            }
        )
    selected.sort(key=lambda item: item["path"])
    return selected


def resolve_closure(catalog: Dict[str, dict], seeds: List[str]) -> tuple[List[dict], List[str]]:
    """Compute BFS transitive dependency closure over catalog['deps']."""
    visited: Set[str] = set()
    missing: List[str] = []
    queue: deque[str] = deque(seeds)
    selected: List[dict] = []

    while queue:
        pkg_name = queue.popleft()
        if pkg_name in visited:
            continue
        visited.add(pkg_name)

        entry = catalog.get(pkg_name)
        if entry is None:
            missing.append(pkg_name)
            continue

        selected.append(
            {
                "name": entry["name"],
                "version": entry.get("version", ""),
                "path": entry["path"],
                "sum": entry.get("sum", ""),
                "pkgsize": int(entry.get("pkgsize", 0)),
            }
        )

        deps = entry.get("deps") or {}
        for dep_name in deps.keys():
            if dep_name not in visited:
                queue.append(dep_name)

    selected.sort(key=lambda item: item["path"])
    return selected, missing


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_directory(repo_dir: Path, manifest_path: Path) -> int:
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    failures = 0
    for item in data.get("packages", []):
        target = repo_dir / item["path"]
        if not target.exists():
            print(f"[MISSING] {item['path']}", file=sys.stderr)
            failures += 1
            continue
        expected = item.get("sum", "").lower()
        if expected and len(expected) == 64:
            actual = sha256_file(target)
            if actual != expected:
                print(f"[SHA256 MISMATCH] {item['path']}: {actual} != {expected}", file=sys.stderr)
                failures += 1
    return failures


def main() -> int:
    parser = argparse.ArgumentParser(description="Resolve FreeBSD pkg/pkgbase repos for offline pfSense media.")
    sub = parser.add_subparsers(dest="command", required=True)

    res = sub.add_parser("resolve", help="Write fetch manifest from packagesite archive.")
    res.add_argument("--catalog", type=Path, required=True)
    res.add_argument("--repo-type", choices=["core", "main"], required=True)
    res.add_argument("--full-mirror", action="store_true", help="Include every package in the repo catalog.")
    res.add_argument("--include-debug", action="store_true")
    res.add_argument("--out", type=Path, required=True)

    ver = sub.add_parser("verify", help="Verify downloaded packages against manifest SHA256 sums.")
    ver.add_argument("--repo-dir", type=Path, required=True)
    ver.add_argument("--manifest", type=Path, required=True)

    args = parser.parse_args()

    if args.command == "verify":
        failures = verify_directory(args.repo_dir, args.manifest)
        if failures:
            print(f"Verification failed for {failures} package(s).", file=sys.stderr)
            return 1
        print("All package checksums verified.")
        return 0

    catalog = read_packagesite_yaml(args.catalog)
    if args.full_mirror:
        packages = select_all_packages(catalog, args.include_debug)
        seeds = ["*full-mirror*"]
        missing: List[str] = []
    else:
        if args.repo_type == "core":
            seeds = list(DEFAULT_CORE_SEEDS)
            if args.include_debug:
                seeds.extend(DEBUG_SEEDS)
        else:
            seeds = list(DEFAULT_MAIN_SEEDS)
        packages, missing = resolve_closure(catalog, seeds)

    total_bytes = sum(p["pkgsize"] for p in packages)

    manifest = {
        "release": RELEASE_TAG,
        "repoType": args.repo_type,
        "fullMirror": args.full_mirror,
        "seeds": seeds,
        "missing": missing,
        "packageCount": len(packages),
        "totalBytes": total_bytes,
        "packages": packages,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(manifest, indent=2) + "\\n", encoding="utf-8")

    list_path = args.out.with_suffix(".paths")
    list_path.write_text("\\n".join(p["path"] for p in packages) + "\\n", encoding="utf-8")

    mode = "full mirror" if args.full_mirror else "base closure"
    print(
        f"Resolved {len(packages)} package(s) ({total_bytes / (1024 * 1024):.1f} MiB) "
        f"for {args.repo_type} repo ({mode})."
    )
    if missing:
        print(f"WARNING: {len(missing)} seed/dep(s) absent from catalog: {', '.join(missing)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;
}
function generateBuildScript(config) {
  const isFreebsd = config.hostOs === "freebsd";
  const shebang = isFreebsd ? "#!/bin/sh" : "#!/usr/bin/env bash";
  const strictFlags = isFreebsd ? "set -eu" : "set -euo pipefail";
  const resolverPython = generateResolverPython(config);
  const pyDelim = chooseSafeDelimiter(resolverPython, "EOF_RESOLVER_PY");
  return `${shebang}
# build-offline-pfsense.sh
# Standalone interactive builder for fully offline pfSense installer media
# Supports pfSense CE 2.9.2-RELEASE (v1.2+) and pfSense 26.10-BETA (Unified pkgbase).
#
# Run interactively (prompts every option step-by-step):
#   chmod +x build-offline-pfsense.sh && ./build-offline-pfsense.sh
#
# Or run non-interactively with flags:
#   ./build-offline-pfsense.sh --non-interactive -r 2.9.2-RELEASE --installer v1.2-RELEASE -i ./netgate-installer-v1.2-RELEASE-amd64.iso -m both -c both -b 115200
${strictFlags}

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# ---- Default values (editable interactively or via CLI flags) ----
PFSENSE_VERSION=${shellQuote(config.version)}
INSTALLER_VERSION=${shellQuote(config.installerVersion)}
INSTALLER_SOURCE_MODE=${shellQuote(config.installerSourceMode)}
INSTALLER_ISO=${shellQuote(config.installerPath)}
INSTALLER_URL=${shellQuote(config.installerDownloadUrl.trim())}
INSTALLER_SHA256=${shellQuote(config.installerSha256.trim())}
MEDIA_FORMAT=${shellQuote(config.mediaFormat)}
CONSOLE_MODE=${shellQuote(config.consoleMode)}
PRIMARY_CONSOLE=${shellQuote(config.primaryConsole)}
BAUD_RATE=${shellQuote(config.baudRate)}
COM_PORT=${shellQuote(config.comPort)}
MIRROR_MODE=${shellQuote(config.mirrorMode)}
CUSTOM_MIRROR_URL=${shellQuote(config.customMirrorUrl.trim())}
SIGNATURE_MODE=${shellQuote(config.signatureMode)}
PATCH_STRATEGY=${shellQuote(config.patchStrategy)}
FULL_REPO_MIRROR=${shellQuote(config.fullRepoMirror ? "1" : "0")}
INCLUDE_DEBUG=${shellQuote(config.includeBaseDebug ? "1" : "0")}
EMBED_CONFIG_XML=${shellQuote(config.embedConfigXml ? "1" : "0")}
CONFIG_XML_PATH=${shellQuote(config.configXmlPath)}
VOLUME_LABEL=${shellQuote(config.volumeLabel)}
OUTPUT_DIR=${shellQuote(config.outputDir)}
CACHE_ROOT=${shellQuote(config.cacheDir)}
MEMSTICK_SIZE_MB=${shellQuote(String(config.memstickSizeMb))}
PERSIST_CONSOLE=${shellQuote(config.persistConsoleOnTarget ? "1" : "0")}
ONLINE_FALLBACK=${shellQuote(config.enableOnlineFallback ? "1" : "0")}
INTERACTIVE=${shellQuote(config.interactivePrompts ? "1" : "0")}
STANDALONE_SINGLE_FILE=${shellQuote(config.standaloneSingleFile ? "1" : "0")}
ASSUME_YES=0
SKIP_DOWNLOAD=0
DRY_RUN=0
VERIFY_ONLY=0

# Auto-detect host OS at runtime (Linux / Docker or FreeBSD)
HOST_OS="linux"
case "$(uname -s)" in
  FreeBSD) HOST_OS="freebsd" ;;
  *) HOST_OS="linux" ;;
esac

log() { printf '[%s] %s\\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'ERROR: %s\\n' "$*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: $(basename "$0") [options]

Interactive mode is ${config.interactivePrompts ? "ENABLED" : "DISABLED"} by default.
Options:
  --interactive         Force interactive prompt wizard
  --non-interactive     Skip prompts and use defaults/flags
  -y, --yes             Accept confirmation prompt automatically
  -i PATH               Local Netgate Installer image (.iso, .iso.gz, .img, .img.gz)
  --installer VER       v1.2-RELEASE | 26.10-BETA | custom
  --installer-url URL   Auto-download base installer ISO/.iso.gz from HTTPS URL
  --sha256 HASH         Expected 64-char SHA256 digest of source installer
  -o DIR                Output directory for .iso, .img, and SHA256SUMS
  --cache-dir DIR       Persistent repo cache directory across rebuilds
  -r, --release VER     2.9.2-RELEASE | 26.10-BETA | 2.8.1-RELEASE | 2.8.0-RELEASE | 2.7.2-RELEASE
  -m FORMAT             iso | memstick | both
  -c MODE               vga | serial | both
  -p PRIMARY            Primary console when -c both: serial | vga
  -b BAUD               115200 | 57600 | 38400 | 19200 | 9600
  --com-port PORT       0x3f8 | 0x2f8 | 0x3e8 | 0x2e8
  --mirror-mode MODE    srv | custom
  --mirror-url URL      Custom HTTPS mirror base URL (when --mirror-mode custom)
  --sig-mode MODE       netgate-pubkey | local-resign
  --patch-strategy STR  file-repo | loopback-http
  --full-mirror         Mirror full pkg repository catalog (recommended)
  --base-only           Resolve base closure only instead of full repo mirror
  --debug               Include kernel debug symbols (~210 MB extra)
  --persist-console     Persist console config on target (default)
  --no-persist-console  Keep console settings on installer media only
  --config-xml PATH     Embed pre-staged config.xml for unattended first boot
  --online-fallback     Allow online fallback if /offline-repo is absent
  -v LABEL              ISO-9660 volume label (1-32 chars A-Z0-9_)
  --skip-download       Reuse existing cached repositories in cache dir
  --verify-only         Verify cached repository SHA256 digests and exit
  --dry-run             Print build plan without downloading or writing media
  -h, --help            Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --interactive) INTERACTIVE=1; shift ;;
    --non-interactive) INTERACTIVE=0; shift ;;
    -y|--yes) ASSUME_YES=1; shift ;;
    -i) INSTALLER_ISO="$2"; INSTALLER_SOURCE_MODE="local"; shift 2 ;;
    --installer) INSTALLER_VERSION="$2"; shift 2 ;;
    --installer-url) INSTALLER_URL="$2"; INSTALLER_SOURCE_MODE="download"; shift 2 ;;
    --sha256) INSTALLER_SHA256="$2"; shift 2 ;;
    -o) OUTPUT_DIR="$2"; shift 2 ;;
    --cache-dir) CACHE_ROOT="$2"; shift 2 ;;
    -r|--release) PFSENSE_VERSION="$2"; shift 2 ;;
    -m) MEDIA_FORMAT="$2"; shift 2 ;;
    -c) CONSOLE_MODE="$2"; shift 2 ;;
    -p) PRIMARY_CONSOLE="$2"; shift 2 ;;
    -b) BAUD_RATE="$2"; shift 2 ;;
    --com-port) COM_PORT="$2"; shift 2 ;;
    --mirror-mode) MIRROR_MODE="$2"; shift 2 ;;
    --mirror-url) CUSTOM_MIRROR_URL="$2"; shift 2 ;;
    --sig-mode) SIGNATURE_MODE="$2"; shift 2 ;;
    --patch-strategy) PATCH_STRATEGY="$2"; shift 2 ;;
    --full-mirror) FULL_REPO_MIRROR=1; shift ;;
    --base-only) FULL_REPO_MIRROR=0; shift ;;
    --debug) INCLUDE_DEBUG=1; shift ;;
    --persist-console) PERSIST_CONSOLE=1; shift ;;
    --no-persist-console) PERSIST_CONSOLE=0; shift ;;
    --config-xml) CONFIG_XML_PATH="$2"; EMBED_CONFIG_XML=1; shift 2 ;;
    --online-fallback) ONLINE_FALLBACK=1; shift ;;
    -v) VOLUME_LABEL="$2"; shift 2 ;;
    --skip-download) SKIP_DOWNLOAD=1; shift ;;
    --verify-only) VERIFY_ONLY=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1 (use --help)" ;;
  esac
done

prompt_line() {
  _prompt="$1"
  _default="$2"
  if [ -n "$_default" ]; then
    printf '%s [%s]: ' "$_prompt" "$_default" >&2
  else
    printf '%s: ' "$_prompt" >&2
  fi
  if ! IFS= read -r _reply; then
    _reply=""
  fi
  if [ -z "$_reply" ]; then
    printf '%s\\n' "$_default"
  else
    printf '%s\\n' "$_reply"
  fi
}

prompt_yes_no() {
  _prompt="$1"
  _default="$2"
  if [ "$_default" = "1" ]; then
    _hint="Y/n"
  else
    _hint="y/N"
  fi
  while :; do
    printf '%s [%s]: ' "$_prompt" "$_hint" >&2
    if ! IFS= read -r _reply; then
      printf '%s\\n' "$_default"
      return 0
    fi
    case "$(printf '%s' "$_reply" | tr 'A-Z' 'a-z')" in
      "") printf '%s\\n' "$_default"; return 0 ;;
      y|yes) printf '1\\n'; return 0 ;;
      n|no) printf '0\\n'; return 0 ;;
      *) printf '  Please enter y or n.\\n' >&2 ;;
    esac
  done
}

prompt_choice() {
  _prompt="$1"
  _default="$2"
  shift 2
  while :; do
    printf '%s (default: %s): ' "$_prompt" "$_default" >&2
    if ! IFS= read -r _reply; then
      printf '%s\\n' "$_default"
      return 0
    fi
    if [ -z "$_reply" ]; then
      printf '%s\\n' "$_default"
      return 0
    fi
    _lower="$(printf '%s' "$_reply" | tr 'A-Z' 'a-z')"
    for _valid in "$@"; do
      if [ "$_lower" = "$_valid" ]; then
        printf '%s\\n' "$_lower"
        return 0
      fi
    done
    printf '  Invalid selection "%s". Choose one of: %s\\n' "$_reply" "$*" >&2
  done
}

run_interactive_wizard() {
  printf '\\n' >&2
  printf '================================================================\\n' >&2
  printf '  pfSense Offline Installer Media Builder (Interactive CLI)     \\n' >&2
  printf '================================================================\\n' >&2
  printf 'Host detected: %s  (press Enter to accept any [default])\\n\\n' "$HOST_OS" >&2

  # 1. Target pfSense release / installer image
  printf '1) Target pfSense release & Netgate Installer:\\n' >&2
  printf '   [1] 2.9.2-RELEASE (netgate-installer-v1.2-RELEASE-amd64)\\n' >&2
  printf '   [2] 26.10-BETA    (netgate-installer-26.10-BETA-amd64, pkgbase)\\n' >&2
  printf '   [3] 2.8.1-RELEASE (netgate-installer-v1.2-RELEASE-amd64)\\n' >&2
  printf '   [4] 2.8.0-RELEASE (netgate-installer-v1.2-RELEASE-amd64)\\n' >&2
  printf '   [5] 2.7.2-RELEASE (Legacy FreeBSD 14.0-CURRENT)\\n' >&2
  _def_rel="1"
  case "$PFSENSE_VERSION" in
    26.10-BETA) _def_rel="2" ;;
    2.8.1-RELEASE) _def_rel="3" ;;
    2.8.0-RELEASE) _def_rel="4" ;;
    2.7.2-RELEASE) _def_rel="5" ;;
  esac
  _rel_pick="$(prompt_choice '   Select release' "$_def_rel" 1 2 3 4 5)"
  case "$_rel_pick" in
    1) PFSENSE_VERSION="2.9.2-RELEASE"; INSTALLER_VERSION="v1.2-RELEASE" ;;
    2) PFSENSE_VERSION="26.10-BETA"; INSTALLER_VERSION="26.10-BETA" ;;
    3) PFSENSE_VERSION="2.8.1-RELEASE"; INSTALLER_VERSION="v1.2-RELEASE" ;;
    4) PFSENSE_VERSION="2.8.0-RELEASE"; INSTALLER_VERSION="v1.2-RELEASE" ;;
    5) PFSENSE_VERSION="2.7.2-RELEASE"; INSTALLER_VERSION="v1.2-RELEASE" ;;
  esac

  # 2. Official Netgate Installer source (local ISO or auto-download URL)
  if [ "$INSTALLER_VERSION" = "26.10-BETA" ]; then
    _suggested_iso="./netgate-installer-26.10-BETA-amd64.iso"
    _suggested_url="https://atxfiles.netgate.com/mirror/downloads/netgate-installer-26.10-BETA-amd64.iso.gz"
  else
    _suggested_iso="./netgate-installer-v1.2-RELEASE-amd64.iso"
    _suggested_url="https://atxfiles.netgate.com/mirror/downloads/netgate-installer-v1.2-RELEASE-amd64.iso.gz"
  fi
  printf '\\n2) Official Netgate Installer source:\\n' >&2
  printf '   [1] local    - Use local ISO file (e.g. ./input-isos/)\\n' >&2
  printf '   [2] download - Auto-download ISO/.iso.gz from HTTPS URL\\n' >&2
  _def_src="1"
  [ "$INSTALLER_SOURCE_MODE" = "download" ] && _def_src="2"
  _src_pick="$(prompt_choice '   Select source [local/download or 1-2]' "$_def_src" 1 2 local download)"
  case "$_src_pick" in
    1|local) INSTALLER_SOURCE_MODE="local" ;;
    2|download) INSTALLER_SOURCE_MODE="download" ;;
  esac
  if [ "$INSTALLER_SOURCE_MODE" = "download" ]; then
    INSTALLER_URL="$(prompt_line '   Installer HTTPS download URL' "\${INSTALLER_URL:-$_suggested_url}")"
  else
    INSTALLER_ISO="$(prompt_line '   Path to Netgate Installer ISO' "\${INSTALLER_ISO:-$_suggested_iso}")"
  fi
  while :; do
    INSTALLER_SHA256="$(prompt_line '   Optional ISO SHA256 (64 hex chars, Enter to skip)' "$INSTALLER_SHA256")"
    if [ -z "$INSTALLER_SHA256" ]; then
      break
    fi
    if printf '%s' "$INSTALLER_SHA256" | grep -Eq '^[A-Fa-f0-9]{64}$'; then
      break
    fi
    printf '   SHA256 must be exactly 64 hexadecimal characters (or leave blank).\\n' >&2
  done

  # 3. Output media format
  printf '\\n3) Output media format:\\n' >&2
  printf '   [1] iso      - Hybrid BIOS + UEFI ISO image\\n' >&2
  printf '   [2] memstick - Raw bootable USB memstick (.img)\\n' >&2
  printf '   [3] both     - Build both ISO and USB memstick\\n' >&2
  _def_media="3"
  case "$MEDIA_FORMAT" in
    iso) _def_media="1" ;;
    memstick) _def_media="2" ;;
    both) _def_media="3" ;;
  esac
  _media_pick="$(prompt_choice '   Select media [iso/memstick/both or 1-3]' "$_def_media" 1 2 3 iso memstick both)"
  case "$_media_pick" in
    1|iso) MEDIA_FORMAT="iso" ;;
    2|memstick) MEDIA_FORMAT="memstick" ;;
    3|both) MEDIA_FORMAT="both" ;;
  esac

  # 4. Console mode (VGA / Serial / Both)
  printf '\\n4) Console output mode:\\n' >&2
  printf '   [1] vga    - Video / UEFI GOP monitor console only\\n' >&2
  printf '   [2] serial - Headless COM/UART serial console only\\n' >&2
  printf '   [3] both   - Dual console (VGA + Serial simultaneously)\\n' >&2
  _def_con="3"
  case "$CONSOLE_MODE" in
    vga) _def_con="1" ;;
    serial) _def_con="2" ;;
    both) _def_con="3" ;;
  esac
  _con_pick="$(prompt_choice '   Select console [vga/serial/both or 1-3]' "$_def_con" 1 2 3 vga serial both)"
  case "$_con_pick" in
    1|vga) CONSOLE_MODE="vga" ;;
    2|serial) CONSOLE_MODE="serial" ;;
    3|both) CONSOLE_MODE="both" ;;
  esac

  if [ "$CONSOLE_MODE" = "both" ]; then
    PRIMARY_CONSOLE="$(prompt_choice '   Primary console [serial/vga]' "$PRIMARY_CONSOLE" serial vga)"
  fi

  if [ "$CONSOLE_MODE" = "serial" ] || [ "$CONSOLE_MODE" = "both" ]; then
    BAUD_RATE="$(prompt_choice '   Serial baud rate [115200/57600/38400/19200/9600]' "$BAUD_RATE" 115200 57600 38400 19200 9600)"
    printf '   COM ports: 0x3f8 (COM1), 0x2f8 (COM2), 0x3e8 (COM3), 0x2e8 (COM4)\\n' >&2
    COM_PORT="$(prompt_choice '   COM port address' "$COM_PORT" 0x3f8 0x2f8 0x3e8 0x2e8)"
  fi

  PERSIST_CONSOLE="$(prompt_yes_no '   Persist console mode onto installed target system?' "$PERSIST_CONSOLE")"

  # 5. Mirror, full repo & offline hook strategy
  printf '\\n5) Package mirror & offline repo strategy:\\n' >&2
  MIRROR_MODE="$(prompt_choice '   Mirror discovery [srv/custom]' "$MIRROR_MODE" srv custom)"
  if [ "$MIRROR_MODE" = "custom" ]; then
    CUSTOM_MIRROR_URL="$(prompt_line '   Custom HTTPS mirror base URL' "$CUSTOM_MIRROR_URL")"
  fi
  FULL_REPO_MIRROR="$(prompt_yes_no '   Mirror full pkg repository (recommended for zero missing deps)?' "$FULL_REPO_MIRROR")"
  SIGNATURE_MODE="$(prompt_choice '   Signature mode [netgate-pubkey/local-resign]' "$SIGNATURE_MODE" netgate-pubkey local-resign)"
  PATCH_STRATEGY="$(prompt_choice '   Offline repo URI [file-repo/loopback-http]' "$PATCH_STRATEGY" file-repo loopback-http)"
  INCLUDE_DEBUG="$(prompt_yes_no '   Include kernel debug symbols (~210 MB extra)?' "$INCLUDE_DEBUG")"

  # 6. config.xml auto-restore & fallback
  printf '\\n6) Optional config & fallback:\\n' >&2
  EMBED_CONFIG_XML="$(prompt_yes_no '   Embed a config.xml for unattended first-boot restore?' "$EMBED_CONFIG_XML")"
  if [ "$EMBED_CONFIG_XML" = "1" ]; then
    CONFIG_XML_PATH="$(prompt_line '   Path to local config.xml' "$CONFIG_XML_PATH")"
  fi
  ONLINE_FALLBACK="$(prompt_yes_no '   Fall back to online Netgate repo if /offline-repo is missing?' "$ONLINE_FALLBACK")"

  # 7. Volume label & directories
  printf '\\n7) Output & cache directories:\\n' >&2
  while :; do
    VOLUME_LABEL="$(prompt_line '   ISO-9660 volume label (1-32 chars A-Z0-9_)' "$VOLUME_LABEL")"
    if printf '%s' "$VOLUME_LABEL" | grep -Eq '^[A-Z0-9_]{1,32}$'; then
      break
    fi
    printf '   Invalid label. Use 1-32 uppercase letters, digits, or underscores.\\n' >&2
  done
  CACHE_ROOT="$(prompt_line '   Persistent repo cache directory' "$CACHE_ROOT")"
  OUTPUT_DIR="$(prompt_line '   Output directory' "$OUTPUT_DIR")"
  if [ "$HOST_OS" = "freebsd" ] && [ "$MEDIA_FORMAT" != "iso" ]; then
    MEMSTICK_SIZE_MB="$(prompt_line '   FreeBSD memstick UFS size in MB' "$MEMSTICK_SIZE_MB")"
  fi
}

finalize_runtime_vars() {
  case "$PFSENSE_VERSION" in
    2.9.2-RELEASE)
      CORE_REPO_PATH="pfSense_v2_9_2_amd64-core"
      MAIN_REPO_PATH="pfSense_v2_9_2_amd64-pfSense_v2_9_2"
      ;;
    26.10-BETA)
      CORE_REPO_PATH="pfSense_v26_10_amd64-core"
      MAIN_REPO_PATH="pfSense_v26_10_amd64-pfSense_v26_10"
      ;;
    2.8.1-RELEASE)
      CORE_REPO_PATH="pfSense_v2_8_1_amd64-core"
      MAIN_REPO_PATH="pfSense_v2_8_1_amd64-pfSense_v2_8_1"
      ;;
    2.8.0-RELEASE)
      CORE_REPO_PATH="pfSense_v2_8_0_amd64-core"
      MAIN_REPO_PATH="pfSense_v2_8_0_amd64-pfSense_v2_8_0"
      ;;
    2.7.2-RELEASE)
      CORE_REPO_PATH="pfSense_v2_7_2_amd64-core"
      MAIN_REPO_PATH="pfSense_v2_7_2_amd64-pfSense_v2_7_2"
      ;;
    *)
      die "Unsupported pfSense version: $PFSENSE_VERSION"
      ;;
  esac

  case "$COM_PORT" in
    0x3f8) UART_NUM="0"; UART_TTY="ttyu0" ;;
    0x2f8) UART_NUM="1"; UART_TTY="ttyu1" ;;
    0x3e8) UART_NUM="2"; UART_TTY="ttyu2" ;;
    0x2e8) UART_NUM="3"; UART_TTY="ttyu3" ;;
    *) die "Unsupported COM port: $COM_PORT" ;;
  esac

  if [ "$CONSOLE_MODE" = "vga" ]; then
    LOADER_CONSOLE="vidconsole,efi"
    BOOT_CONFIG_FLAGS="-V"
    CONSOLE_TAG="vga"
  elif [ "$CONSOLE_MODE" = "serial" ]; then
    LOADER_CONSOLE="comconsole"
    BOOT_CONFIG_FLAGS="-Dh -S\${BAUD_RATE}"
    CONSOLE_TAG="serial-\${BAUD_RATE}-uart\${UART_NUM}"
  else
    if [ "$PRIMARY_CONSOLE" = "vga" ]; then
      LOADER_CONSOLE="vidconsole,comconsole"
    else
      LOADER_CONSOLE="comconsole,vidconsole"
    fi
    BOOT_CONFIG_FLAGS="-D -S\${BAUD_RATE}"
    CONSOLE_TAG="dual-\${PRIMARY_CONSOLE}-\${BAUD_RATE}"
  fi

  case "$MEDIA_FORMAT" in
    iso|memstick|both) ;;
    *) die "Unsupported media format: $MEDIA_FORMAT (expected iso, memstick, or both)" ;;
  esac

  WORK_DIR="\${OUTPUT_DIR}/.work-\${PFSENSE_VERSION}"
  ROOTFS_DIR="\${WORK_DIR}/rootfs"
  CACHE_DIR="\${CACHE_ROOT}/\${PFSENSE_VERSION}"
  ISO_NAME="pfSense-\${PFSENSE_VERSION}-offline-\${CONSOLE_TAG}-amd64.iso"
  IMG_NAME="pfSense-\${PFSENSE_VERSION}-offline-\${CONSOLE_TAG}-memstick-amd64.img"

  if [ "$INSTALLER_SOURCE_MODE" = "download" ]; then
    INSTALLER_TARGET_ISO="\${CACHE_ROOT}/installers/netgate-installer-\${INSTALLER_VERSION}-amd64.iso"
  else
    INSTALLER_TARGET_ISO="\${INSTALLER_ISO}"
  fi

  if [ "$STANDALONE_SINGLE_FILE" = "1" ]; then
    RESOLVER_PATH="\${WORK_DIR}/resolve_pkg_deps.py"
  else
    RESOLVER_PATH="\${SCRIPT_DIR}/resolve_pkg_deps.py"
  fi
}

print_summary() {
  cat <<EOF

----------------------------------------------------------------
  Build Plan Summary
----------------------------------------------------------------
  Host OS:        \${HOST_OS}
  Release:        \${PFSENSE_VERSION}
  Installer ver:  \${INSTALLER_VERSION}
  Source mode:    \${INSTALLER_SOURCE_MODE}
  Source ISO:     \${INSTALLER_TARGET_ISO}
  Download URL:   \${INSTALLER_URL:-none}
  SHA256 pin:     \${INSTALLER_SHA256:-none}
  Media output:   \${MEDIA_FORMAT}
  Console mode:   \${CONSOLE_MODE} (primary: \${PRIMARY_CONSOLE}, baud: \${BAUD_RATE}, port: \${COM_PORT})
  Persist target: \${PERSIST_CONSOLE}
  Mirror mode:    \${MIRROR_MODE}\${CUSTOM_MIRROR_URL:+ (\${CUSTOM_MIRROR_URL})}
  Full mirror:    \${FULL_REPO_MIRROR}
  Signature mode: \${SIGNATURE_MODE}
  Patch strategy: \${PATCH_STRATEGY}
  Debug symbols:  \${INCLUDE_DEBUG}
  Embed config:   \${EMBED_CONFIG_XML}\${CONFIG_XML_PATH:+ (\${CONFIG_XML_PATH})}
  Online fallback:\${ONLINE_FALLBACK}
  Volume label:   \${VOLUME_LABEL}
  Repo cache dir: \${CACHE_DIR}
  Output dir:     \${OUTPUT_DIR}
  Output ISO:     \${ISO_NAME}
  Output USB:     \${IMG_NAME}
----------------------------------------------------------------
EOF
}

write_embedded_resolver() {
  mkdir -p "\${WORK_DIR}"
  cat <<'${pyDelim}' > "\${RESOLVER_PATH}"
${resolverPython.endsWith("\n") ? resolverPython : `${resolverPython}
`}${pyDelim}
  chmod 755 "\${RESOLVER_PATH}"
}

check_dependencies() {
  if [ "$HOST_OS" = "freebsd" ]; then
    for bin in curl tar python3 makefs mkimg sha256 drill; do
      if ! command -v "$bin" >/dev/null 2>&1; then
        die "Missing required FreeBSD tool: $bin (install via pkg install curl python3)"
      fi
    done
  else
    missing=""
    for bin in curl python3 xorriso 7z sgdisk sha256sum dig tar zstd; do
      if ! command -v "$bin" >/dev/null 2>&1; then
        missing="$missing $bin"
      fi
    done
    if [ -n "$missing" ]; then
      die "Missing required Linux tools:$missing
Run inside the provided Docker image, or install on Debian/Ubuntu:
  sudo apt-get install -y curl wget rsync python3 xorriso squashfs-tools p7zip-full gdisk dnsutils mtools dosfstools bsdmainutils zstd xz-utils jq"
    fi
    if [ "$MEDIA_FORMAT" = "memstick" ] || [ "$MEDIA_FORMAT" = "both" ]; then
      command -v mcopy >/dev/null 2>&1 || log "TIP: Install mtools (mcopy/mmd) for FAT ESP memstick customization."
    fi
  fi
}

calc_sha256() {
  if [ "$HOST_OS" = "freebsd" ]; then
    sha256 -q "$1"
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

resolve_mirror_host() {
  if [ "$MIRROR_MODE" = "custom" ] && [ -n "$CUSTOM_MIRROR_URL" ]; then
    printf '%s\\n' "$CUSTOM_MIRROR_URL"
    return 0
  fi
  if [ "$HOST_OS" = "freebsd" ]; then
    srv_host="$(drill -t SRV _https._tcp.pkg.pfsense.org 2>/dev/null | awk '$4 == "SRV" {print $8}' | sed 's/\\.$//' | head -n1 || true)"
  else
    srv_host="$(dig +short SRV _https._tcp.pkg.pfsense.org 2>/dev/null | sort -n | awk '{print $4}' | sed 's/\\.$//' | head -n1 || true)"
  fi
  if [ -z "$srv_host" ]; then
    srv_host="pkg00-atx.netgate.com"
  fi
  printf 'https://%s\\n' "$srv_host"
}

prepare_source_iso() {
  if [ "$INSTALLER_SOURCE_MODE" = "download" ]; then
    [ -n "$INSTALLER_URL" ] || die "Auto-download mode requires --installer-url."
    mkdir -p "$(dirname "$INSTALLER_TARGET_ISO")"
    if [ ! -f "$INSTALLER_TARGET_ISO" ]; then
      log "Downloading base Netgate Installer from \${INSTALLER_URL}..."
      case "$INSTALLER_URL" in
        *.gz)
          _tmp_gz="\${INSTALLER_TARGET_ISO}.gz"
          curl -fSL --retry 3 --retry-delay 2 "$INSTALLER_URL" -o "$_tmp_gz"
          log "Decompressing gzipped installer image..."
          gzip -df "$_tmp_gz"
          ;;
        *)
          curl -fSL --retry 3 --retry-delay 2 "$INSTALLER_URL" -o "$INSTALLER_TARGET_ISO"
          ;;
      esac
    else
      log "Reusing cached installer ISO: \${INSTALLER_TARGET_ISO}"
    fi
  fi

  [ -f "\${INSTALLER_TARGET_ISO}" ] || die "Netgate Installer image not found: \${INSTALLER_TARGET_ISO}
Place netgate-installer-v1.2-RELEASE-amd64.{iso,img,iso.gz,img.gz} or netgate-installer-26.10-BETA-amd64.{iso,img,iso.gz,img.gz} into ./input-isos, or enable Auto-Download."

  case "\${INSTALLER_TARGET_ISO}" in
    *.img.gz)
      _decompressed="\${WORK_DIR}/installer-unpacked.img"
      mkdir -p "\${WORK_DIR}"
      log "Decompressing local gzipped installer memstick image..."
      gzip -dc "\${INSTALLER_TARGET_ISO}" > "\${_decompressed}"
      INSTALLER_TARGET_ISO="\${_decompressed}"
      ;;
    *.iso.gz|*.gz)
      _decompressed="\${WORK_DIR}/installer-unpacked.iso"
      mkdir -p "\${WORK_DIR}"
      log "Decompressing local gzipped installer ISO..."
      gzip -dc "\${INSTALLER_TARGET_ISO}" > "\${_decompressed}"
      INSTALLER_TARGET_ISO="\${_decompressed}"
      ;;
  esac

  if [ -n "\${INSTALLER_SHA256}" ]; then
    log "Verifying source installer SHA256..."
    actual="$(calc_sha256 "\${INSTALLER_TARGET_ISO}")"
    if [ "$(printf '%s' "$actual" | tr 'A-F' 'a-f')" != "$(printf '%s' "$INSTALLER_SHA256" | tr 'A-F' 'a-f')" ]; then
      die "Source ISO SHA256 mismatch! got=$actual expected=\${INSTALLER_SHA256}"
    fi
    log "Source ISO SHA256 verified."
  fi
}

fetch_repo_catalog() {
  mirror_url="$1"
  repo_name="$2"
  repo_type="$3"
  dest="\${CACHE_DIR}/\${repo_name}"
  mkdir -p "\${dest}/All"

  for meta_file in meta.conf meta.txz packagesite.pkg digests.txz; do
    if curl -fsSL "\${mirror_url}/\${repo_name}/\${meta_file}" -o "\${dest}/\${meta_file}" 2>/dev/null; then
      log "Fetched \${repo_name}/\${meta_file}"
    fi
  done

  if [ ! -f "\${dest}/packagesite.pkg" ]; then
    curl -fsSL "\${mirror_url}/\${repo_name}/packagesite.txz" -o "\${dest}/packagesite.pkg"
  fi

  mirror_flag=""
  [ "\${FULL_REPO_MIRROR}" = "1" ] && mirror_flag="--full-mirror"
  debug_flag=""
  [ "\${INCLUDE_DEBUG}" = "1" ] && debug_flag="--include-debug"

  # shellcheck disable=SC2086
  python3 "\${RESOLVER_PATH}" resolve \\
    --catalog "\${dest}/packagesite.pkg" \\
    --repo-type "\${repo_type}" \\
    \${mirror_flag} \\
    \${debug_flag} \\
    --out "\${dest}/manifest.json"
}

download_repo_packages() {
  mirror_url="$1"
  repo_name="$2"
  dest="\${CACHE_DIR}/\${repo_name}"
  paths_file="\${dest}/manifest.paths"

  [ -f "\${paths_file}" ] || die "Missing resolved package list: \${paths_file}"
  total="$(grep -c . "\${paths_file}" || echo 0)"
  idx=0
  while IFS= read -r rel_path || [ -n "$rel_path" ]; do
    [ -z "$rel_path" ] && continue
    idx=$((idx + 1))
    out_file="\${dest}/\${rel_path}"
    mkdir -p "$(dirname "$out_file")"
    if [ ! -f "$out_file" ]; then
      printf '[%d/%d] %s\\n' "$idx" "$total" "$rel_path"
      curl -fsSL --retry 3 --retry-delay 2 "\${mirror_url}/\${repo_name}/\${rel_path}" -o "$out_file"
    fi
  done < "\${paths_file}"
}

verify_cached_repos() {
  python3 "\${RESOLVER_PATH}" verify \\
    --repo-dir "\${CACHE_DIR}/\${CORE_REPO_PATH}" \\
    --manifest "\${CACHE_DIR}/\${CORE_REPO_PATH}/manifest.json"
  python3 "\${RESOLVER_PATH}" verify \\
    --repo-dir "\${CACHE_DIR}/\${MAIN_REPO_PATH}" \\
    --manifest "\${CACHE_DIR}/\${MAIN_REPO_PATH}/manifest.json"
}

extract_installer() {
  log "Extracting Netgate Installer image -> \${ROOTFS_DIR}"
  rm -rf "\${ROOTFS_DIR}"
  mkdir -p "\${ROOTFS_DIR}"
  if [ "$HOST_OS" = "freebsd" ]; then
    tar -xpf "\${INSTALLER_TARGET_ISO}" -C "\${ROOTFS_DIR}"
  else
    case "\${INSTALLER_TARGET_ISO}" in
      *.img)
        if ! command -v mmls >/dev/null 2>&1 || ! command -v tsk_recover >/dev/null 2>&1; then
          die "Extracting FreeBSD UFS2 memstick .img files on Linux requires sleuthkit (mmls & tsk_recover).
Rebuild the Docker image (docker compose up -d --build) or install: sudo apt-get install -y sleuthkit"
        fi
        log "Inspecting GPT/MBR partition layout of memstick image with mmls..."
        _mmls_out="$(mmls -r "\${INSTALLER_TARGET_ISO}" 2>/dev/null || mmls "\${INSTALLER_TARGET_ISO}" 2>/dev/null || true)"
        _part_info="$(printf '%s\\n' "\${_mmls_out}" | python3 -c '
import re, sys
text = sys.stdin.read()
ufs = []
efi = []
for line in text.splitlines():
    m = re.match(r"^\\s*\\d+:\\s+\\S+\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(.+)$", line)
    if not m:
        continue
    start, _end, length, desc = int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4)
    low = desc.lower()
    if any(k in low for k in ("freebsd-ufs", "freebsd ufs", "4.2bsd", " ufs")):
        ufs.append((length, start, desc.strip()))
    elif "efi" in low:
        efi.append((length, start, desc.strip()))
ufs.sort(reverse=True)
efi.sort(reverse=True)
u_start = ufs[0][1] if ufs else ""
e_start = efi[0][1] if efi else ""
e_len = efi[0][0] if efi else ""
print(f"{u_start}|{e_start}|{e_len}")
')"
        _ufs_start="$(printf '%s' "\${_part_info}" | cut -d'|' -f1)"
        _efi_start="$(printf '%s' "\${_part_info}" | cut -d'|' -f2)"
        _efi_len="$(printf '%s' "\${_part_info}" | cut -d'|' -f3)"

        if [ -n "\${_ufs_start}" ]; then
          log "Extracting FreeBSD UFS2 root filesystem from sector \${_ufs_start} via tsk_recover..."
          if ! tsk_recover -a -f ufs2 -o "\${_ufs_start}" "\${INSTALLER_TARGET_ISO}" "\${ROOTFS_DIR}"; then
            log "Retrying UFS extraction with ufs1/auto-detect..."
            tsk_recover -a -f ufs1 -o "\${_ufs_start}" "\${INSTALLER_TARGET_ISO}" "\${ROOTFS_DIR}" \\
              || tsk_recover -a -o "\${_ufs_start}" "\${INSTALLER_TARGET_ISO}" "\${ROOTFS_DIR}"
          fi
        else
          log "No GPT/MBR UFS offset reported by mmls; attempting direct raw UFS2 extraction..."
          if ! tsk_recover -a -f ufs2 "\${INSTALLER_TARGET_ISO}" "\${ROOTFS_DIR}"; then
            tsk_recover -a "\${INSTALLER_TARGET_ISO}" "\${ROOTFS_DIR}" \\
              || die "Could not locate a FreeBSD UFS filesystem inside \${INSTALLER_TARGET_ISO}. Try using the .iso/.iso.gz Netgate Installer instead."
          fi
        fi

        if [ -n "\${_efi_start}" ] && [ -n "\${_efi_len}" ] && [ ! -f "\${ROOTFS_DIR}/boot/efiboot.img" ]; then
          mkdir -p "\${ROOTFS_DIR}/boot"
          log "Capturing EFI system partition (sector \${_efi_start}, \${_efi_len} sectors) -> boot/efiboot.img"
          dd if="\${INSTALLER_TARGET_ISO}" of="\${ROOTFS_DIR}/boot/efiboot.img" bs=512 skip="\${_efi_start}" count="\${_efi_len}" status=none || true
        fi

        [ -d "\${ROOTFS_DIR}/boot" ] || die "Extracted memstick image is missing /boot \u2014 verify the source Netgate Installer .img is valid."
        chmod -R u+w "\${ROOTFS_DIR}" || true
        ;;
      *)
        if xorriso -osirrox on -indev "\${INSTALLER_TARGET_ISO}" -extract / "\${ROOTFS_DIR}" >/dev/null 2>&1; then
          chmod -R u+w "\${ROOTFS_DIR}"
        else
          7z x -y "-o\${ROOTFS_DIR}" "\${INSTALLER_TARGET_ISO}" >/dev/null
        fi
        ;;
    esac
  fi
}

write_dynamic_loader_conf() {
  target_conf="\${ROOTFS_DIR}/boot/loader.conf.local"
  cat <<EOF > "\${target_conf}"
# /boot/loader.conf.local \u2014 generated at runtime by build-offline-pfsense.sh
# Target: \${PFSENSE_VERSION} | Installer: \${INSTALLER_VERSION} | Console: \${CONSOLE_MODE}

autoboot_delay="3"
kern.geom.label.disk_ident.enable="0"
kern.geom.label.gptid.enable="0"
cryptodev_load="YES"
zfs_load="YES"
EOF

  if [ "$CONSOLE_MODE" = "vga" ]; then
    cat <<EOF >> "\${target_conf}"
boot_multicons="NO"
boot_serial="NO"
console="\${LOADER_CONSOLE}"
efi_max_resolution="1024x768"
hw.vga.textmode="0"
EOF
  elif [ "$CONSOLE_MODE" = "serial" ]; then
    cat <<EOF >> "\${target_conf}"
boot_multicons="NO"
boot_serial="YES"
console="\${LOADER_CONSOLE}"
comconsole_speed="\${BAUD_RATE}"
comconsole_port="\${COM_PORT}"
hint.uart.\${UART_NUM}.flags="0x10"
EOF
  else
    _serial_boot="NO"
    [ "$PRIMARY_CONSOLE" = "serial" ] && _serial_boot="YES"
    cat <<EOF >> "\${target_conf}"
boot_multicons="YES"
boot_serial="\${_serial_boot}"
console="\${LOADER_CONSOLE}"
comconsole_speed="\${BAUD_RATE}"
comconsole_port="\${COM_PORT}"
hint.uart.\${UART_NUM}.flags="0x10"
efi_max_resolution="1024x768"
EOF
  fi

  cat <<EOF >> "\${target_conf}"
offline_repo_strategy="\${PATCH_STRATEGY}"
offline_full_mirror="\${FULL_REPO_MIRROR}"
offline_persist_console="\${PERSIST_CONSOLE}"
offline_online_fallback="\${ONLINE_FALLBACK}"
EOF
}

write_dynamic_repo_conf() {
  _base_uri="file:///offline-repo"
  [ "$PATCH_STRATEGY" = "loopback-http" ] && _base_uri="http://127.0.0.1:18080/offline-repo"

  if [ "$SIGNATURE_MODE" = "local-resign" ]; then
    _sig_type="fingerprints"
    _sig_key_line='  fingerprints: "/usr/share/keys/offline-repo",'
  else
    _sig_type="pubkey"
    _sig_key_line='  pubkey: "/etc/ssl/certs/pkg.pfsense.org.crt",'
  fi

  cat <<EOF > "\${ROOTFS_DIR}/etc/offline-media/pfSense.conf"
# /usr/local/etc/pkg/repos/pfSense.conf \u2014 Offline media override (\${PFSENSE_VERSION})
FreeBSD: { enabled: no }

pfSense-core: {
  url: "\${_base_uri}/\${CORE_REPO_PATH}",
  mirror_type: "none",
  signature_type: "\${_sig_type}",
\${_sig_key_line}
  enabled: yes,
  priority: 100
}

pfSense: {
  url: "\${_base_uri}/\${MAIN_REPO_PATH}",
  mirror_type: "none",
  signature_type: "\${_sig_type}",
\${_sig_key_line}
  enabled: yes,
  priority: 100
}
EOF
  cp -f "\${ROOTFS_DIR}/etc/offline-media/pfSense.conf" "\${ROOTFS_DIR}/usr/local/etc/pkg/repos/pfSense.conf"
}

write_dynamic_offline_hook() {
  cat <<EOF > "\${ROOTFS_DIR}/usr/local/sbin/offline-installer-hook.sh"
#!/bin/sh
set -eu
REPO_ROOT="/offline-repo"
CORE_DIR="\\\${REPO_ROOT}/\${CORE_REPO_PATH}"
MAIN_DIR="\\\${REPO_ROOT}/\${MAIN_REPO_PATH}"
REPO_CONF="/usr/local/etc/pkg/repos/pfSense.conf"
CONSOLE_MODE='\${CONSOLE_MODE}'
BAUD_RATE='\${BAUD_RATE}'
UART_TTY='\${UART_TTY}'
PERSIST_CONSOLE='\${PERSIST_CONSOLE}'
ONLINE_FALLBACK='\${ONLINE_FALLBACK}'
PATCH_STRATEGY='\${PATCH_STRATEGY}'

if [ ! -d "\\\${CORE_DIR}" ] || [ ! -d "\\\${MAIN_DIR}" ]; then
  [ "\\\${ONLINE_FALLBACK}" = "1" ] && exit 0
  printf '[offline-hook] ERROR: Offline repo missing under %s\\n' "\\\${REPO_ROOT}" >&2
  exit 1
fi

if [ "\\\${PATCH_STRATEGY}" = "loopback-http" ] && command -v python3 >/dev/null 2>&1; then
  nohup python3 -m http.server 18080 --bind 127.0.0.1 --directory / >/tmp/offline-httpd.log 2>&1 &
  sleep 1
fi

mkdir -p /usr/local/etc/pkg/repos
cp -f /etc/offline-media/pfSense.conf "\\\${REPO_CONF}"
export OFFLINE_INSTALL="1"
export ASSUME_ALWAYS_YES="yes"
export IGNORE_OSVERSION="yes"
export PKG_CACHEDIR="\\\${REPO_ROOT}/cache"

if [ "\\\${1:-bootstrap}" = "post-install" ]; then
  TARGET_ROOT="\\\${2:-/mnt}"
  if [ "\\\${PERSIST_CONSOLE}" = "1" ] && [ -d "\\\${TARGET_ROOT}/boot" ]; then
    cp -f /boot/loader.conf.local "\\\${TARGET_ROOT}/boot/loader.conf.local"
    [ -f /boot.config ] && cp -f /boot.config "\\\${TARGET_ROOT}/boot.config"
    if [ "\\\${CONSOLE_MODE}" = "serial" ] || [ "\\\${CONSOLE_MODE}" = "both" ]; then
      if [ -f "\\\${TARGET_ROOT}/etc/ttys" ]; then
        sed -i '' "s|^#\\?\\\${UART_TTY}.*|\\\${UART_TTY} \\"/usr/libexec/getty std.\\\${BAUD_RATE}\\" vt100 onifconsole secure|" "\\\${TARGET_ROOT}/etc/ttys" || true
      fi
    fi
  fi
  if [ -f /etc/offline-media/config.xml ] && [ -d "\\\${TARGET_ROOT}/cf/conf" ]; then
    cp -f /etc/offline-media/config.xml "\\\${TARGET_ROOT}/cf/conf/config.xml"
    chmod 640 "\\\${TARGET_ROOT}/cf/conf/config.xml"
  fi
fi
EOF
  chmod 755 "\${ROOTFS_DIR}/usr/local/sbin/offline-installer-hook.sh"
}

inject_offline_payload() {
  log "Injecting offline repositories into \${ROOTFS_DIR}/offline-repo"
  rm -rf "\${ROOTFS_DIR}/offline-repo"
  mkdir -p "\${ROOTFS_DIR}/offline-repo" "\${ROOTFS_DIR}/etc/offline-media" "\${ROOTFS_DIR}/usr/local/sbin" "\${ROOTFS_DIR}/usr/local/etc/pkg/repos" "\${ROOTFS_DIR}/boot"

  if command -v rsync >/dev/null 2>&1; then
    rsync -a "\${CACHE_DIR}/\${CORE_REPO_PATH}" "\${ROOTFS_DIR}/offline-repo/"
    rsync -a "\${CACHE_DIR}/\${MAIN_REPO_PATH}" "\${ROOTFS_DIR}/offline-repo/"
  else
    cp -R "\${CACHE_DIR}/\${CORE_REPO_PATH}" "\${ROOTFS_DIR}/offline-repo/\${CORE_REPO_PATH}"
    cp -R "\${CACHE_DIR}/\${MAIN_REPO_PATH}" "\${ROOTFS_DIR}/offline-repo/\${MAIN_REPO_PATH}"
  fi

  write_dynamic_repo_conf
  write_dynamic_offline_hook
  write_dynamic_loader_conf
  printf '%s\\n' "\${BOOT_CONFIG_FLAGS}" > "\${ROOTFS_DIR}/boot.config"

  rc_local="\${ROOTFS_DIR}/etc/rc.local"
  if [ -f "\${rc_local}" ] && ! grep -q "offline-installer-hook.sh" "\${rc_local}"; then
    printf '\\n# Added by build-offline-pfsense.sh\\n/usr/local/sbin/offline-installer-hook.sh bootstrap\\n' >> "\${rc_local}"
  elif [ ! -f "\${rc_local}" ]; then
    printf '#!/bin/sh\\n/usr/local/sbin/offline-installer-hook.sh bootstrap\\n' > "\${rc_local}"
    chmod 755 "\${rc_local}"
  fi

  if [ "\${EMBED_CONFIG_XML}" = "1" ]; then
    [ -f "\${CONFIG_XML_PATH}" ] || die "config.xml not found at \${CONFIG_XML_PATH}"
    cp -f "\${CONFIG_XML_PATH}" "\${ROOTFS_DIR}/etc/offline-media/config.xml"
    log "Staged embedded config.xml for unattended restore."
  fi

  if [ "$SIGNATURE_MODE" = "local-resign" ]; then
    mkdir -p "\${ROOTFS_DIR}/usr/share/keys/offline-repo/trusted"
    log "NOTE: Place your local trusted key fingerprint inside \${ROOTFS_DIR}/usr/share/keys/offline-repo/trusted/."
  else
    log "Preserving official Netgate repository public key (/etc/ssl/certs/pkg.pfsense.org.crt)."
  fi
}

build_iso() {
  out_iso="\${OUTPUT_DIR}/\${ISO_NAME}"
  log "Building bootable hybrid ISO (BIOS + UEFI) -> \${out_iso}"
  if [ "$HOST_OS" = "freebsd" ]; then
    makefs -t cd9660 \\
      -o "rockridge,label=\${VOLUME_LABEL}" \\
      -o "bootimage=i386;\${ROOTFS_DIR}/boot/cdboot" \\
      -o "no-emul-boot" \\
      -o "bootimage=i386;\${ROOTFS_DIR}/boot/efiboot.img" \\
      -o "platformid=efi" \\
      "\${out_iso}" "\${ROOTFS_DIR}"
  else
    boot_args=""
    if [ -f "\${ROOTFS_DIR}/boot/cdboot" ] && [ -f "\${ROOTFS_DIR}/boot/efiboot.img" ]; then
      boot_args="-b boot/cdboot -no-emul-boot -boot-load-size 4 -eltorito-alt-boot -e boot/efiboot.img -no-emul-boot -isohybrid-gpt-basdat"
    elif [ -f "\${ROOTFS_DIR}/boot/efiboot.img" ]; then
      log "NOTE: boot/cdboot absent in source image; building UEFI-only bootable ISO."
      boot_args="-e boot/efiboot.img -no-emul-boot -isohybrid-gpt-basdat"
    elif [ -f "\${ROOTFS_DIR}/boot/cdboot" ]; then
      boot_args="-b boot/cdboot -no-emul-boot -boot-load-size 4"
    else
      die "Missing bootloader files (boot/cdboot and boot/efiboot.img) in extracted image."
    fi
    # shellcheck disable=SC2086
    xorriso -as mkisofs \\
      -V "\${VOLUME_LABEL}" \\
      -R -J -joliet-long \\
      \${boot_args} \\
      -o "\${out_iso}" \\
      "\${ROOTFS_DIR}"
  fi
  log "ISO written: \${out_iso}"
}

build_memstick() {
  out_img="\${OUTPUT_DIR}/\${IMG_NAME}"
  out_iso="\${OUTPUT_DIR}/\${ISO_NAME}"
  log "Building bootable USB memstick image -> \${out_img}"
  if [ "$HOST_OS" = "freebsd" ]; then
    ufs_img="\${WORK_DIR}/rootfs.ufs.img"
    makefs -t ffs -B little -o version=2,label=pfSenseOffline,bsize=32768,fsize=4096 \\
      -s "\${MEMSTICK_SIZE_MB}m" "\${ufs_img}" "\${ROOTFS_DIR}"
    if [ -f "\${ROOTFS_DIR}/boot/efiboot.img" ]; then
      mkimg -s gpt -f raw \\
        -b "\${ROOTFS_DIR}/boot/pmbr" \\
        -p freebsd-boot/gptboot:="\${ROOTFS_DIR}/boot/gptboot" \\
        -p efi:="\${ROOTFS_DIR}/boot/efiboot.img" \\
        -p freebsd-ufs:="\${ufs_img}" \\
        -o "\${out_img}"
    else
      mkimg -s gpt -f raw \\
        -b "\${ROOTFS_DIR}/boot/pmbr" \\
        -p freebsd-boot/gptboot:="\${ROOTFS_DIR}/boot/gptboot" \\
        -p freebsd-ufs:="\${ufs_img}" \\
        -o "\${out_img}"
    fi
  else
    if [ ! -f "\${out_iso}" ]; then
      build_iso
    fi
    cp -f "\${out_iso}" "\${out_img}"
    if [ -f "\${ROOTFS_DIR}/boot/pmbr" ] && command -v dd >/dev/null 2>&1; then
      dd if="\${ROOTFS_DIR}/boot/pmbr" of="\${out_img}" bs=446 count=1 conv=notrunc status=none || true
    fi
    sgdisk --verify "\${out_img}" >/dev/null 2>&1 || log "NOTE: Run on FreeBSD host for native UFS/GPT makefs+mkimg memstick output."
  fi
  log "Memstick image written: \${out_img}"
}

write_checksums() {
  (
    cd "\${OUTPUT_DIR}"
    sha_cmd="sha256sum"
    command -v sha256sum >/dev/null 2>&1 || sha_cmd="sha256 -r"
    $sha_cmd pfSense-*-offline-* > SHA256SUMS
    log "Checksums written to \${OUTPUT_DIR}/SHA256SUMS"
  )
}

main() {
  if [ "$INTERACTIVE" = "1" ]; then
    run_interactive_wizard
  fi

  finalize_runtime_vars
  print_summary

  if [ "\${DRY_RUN}" = "1" ]; then
    log "Dry run complete \u2014 no files downloaded or media written."
    exit 0
  fi

  if [ "$INTERACTIVE" = "1" ] && [ "$ASSUME_YES" = "0" ]; then
    _go="$(prompt_yes_no 'Proceed to download packages and build offline media?' '1')"
    if [ "$_go" != "1" ]; then
      log "Aborted by user."
      exit 0
    fi
  fi

  mkdir -p "\${OUTPUT_DIR}" "\${CACHE_DIR}"
  if [ "$STANDALONE_SINGLE_FILE" = "1" ]; then
    write_embedded_resolver
  fi

  if [ "\${VERIFY_ONLY}" = "1" ]; then
    verify_cached_repos
    exit 0
  fi

  check_dependencies
  prepare_source_iso

  if [ "\${SKIP_DOWNLOAD}" = "0" ]; then
    mirror_url="$(resolve_mirror_host)"
    log "Using package mirror: \${mirror_url}"
    fetch_repo_catalog "\${mirror_url}" "\${CORE_REPO_PATH}" "core"
    fetch_repo_catalog "\${mirror_url}" "\${MAIN_REPO_PATH}" "main"
    download_repo_packages "\${mirror_url}" "\${CORE_REPO_PATH}"
    download_repo_packages "\${mirror_url}" "\${MAIN_REPO_PATH}"
  else
    log "Skipping downloads; reusing cached repositories under \${CACHE_DIR}"
  fi

  verify_cached_repos
  extract_installer
  inject_offline_payload

  case "\${MEDIA_FORMAT}" in
    iso)
      build_iso
      ;;
    memstick)
      build_memstick
      ;;
    both)
      build_iso
      build_memstick
      ;;
  esac

  write_checksums
  log "Offline build complete."
}

main "$@"
`;
}
function chooseSafeDelimiter(content, base) {
  let delim = base;
  let counter = 1;
  while (content.includes(`
${delim}
`) || content.endsWith(`
${delim}`) || content === delim) {
    delim = `${base}_${counter}`;
    counter += 1;
  }
  return delim;
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var APP_ROOT = path.basename(__dirname) === "dist-server" ? path.resolve(__dirname, "..") : __dirname;
var PORT = Number(process.env.PORT || 3e3);
var NODE_ENV = process.env.NODE_ENV || "development";
var INPUT_DIR = path.resolve(process.env.INPUT_DIR || path.join(APP_ROOT, "input-isos"));
var CACHE_DIR = path.resolve(process.env.CACHE_DIR || path.join(APP_ROOT, "repo-cache"));
var INSTALLER_CACHE_DIR = path.resolve(CACHE_DIR, "installers");
var OUTPUT_DIR = path.resolve(process.env.OUTPUT_DIR || path.join(APP_ROOT, "output-media"));
var JOBS_FILE = path.join(OUTPUT_DIR, ".jobs.json");
var MAX_JOBS = 25;
var MAX_DOWNLOAD_JOBS = 15;
var MAX_INSTALLER_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;
var MAX_DOWNLOAD_REDIRECTS = 5;
var MAX_LOG_LINES = 1500;
var MAX_CONFIG_XML_BYTES = 256 * 1024;
var REQUIRED_TOOLS = [
  { name: "bash", requiredFor: "Build script runner", core: true },
  { name: "curl", requiredFor: "Mirror package & ISO downloads", core: true },
  { name: "wget", requiredFor: "Fallback HTTP downloads" },
  { name: "python3", requiredFor: "Repo catalog resolver & SHA256 verifier", core: true },
  { name: "xorriso", requiredFor: "Hybrid BIOS + UEFI ISO authoring", core: true },
  { name: "7z", requiredFor: "Installer ISO extraction fallback", core: true },
  { name: "mmls", requiredFor: "FreeBSD GPT/MBR partition detection for .img installers" },
  { name: "tsk_recover", requiredFor: "Unprivileged FreeBSD UFS2 extraction for .img installers" },
  { name: "unsquashfs", requiredFor: "SquashFS extraction fallback" },
  { name: "sgdisk", requiredFor: "GPT / memstick verification", core: true },
  { name: "dig", requiredFor: "Netgate DNS SRV mirror lookup", core: true },
  { name: "sha256sum", requiredFor: "Image & package checksums", core: true },
  { name: "zstd", requiredFor: "FreeBSD pkgbase catalog extraction", core: true },
  { name: "gzip", requiredFor: "Decompressing .iso.gz/.img.gz downloads" },
  { name: "rsync", requiredFor: "Offline repository payload sync" },
  { name: "jq", requiredFor: "JSON metadata inspection" },
  { name: "mcopy", requiredFor: "Optional FAT ESP memstick tweaks" }
];
var CORE_TOOL_NAMES = new Set(REQUIRED_TOOLS.filter((t) => t.core).map((t) => t.name));
var ALLOW_VERSIONS = /* @__PURE__ */ new Set([
  "2.9.2-RELEASE",
  "26.10-BETA",
  "2.8.1-RELEASE",
  "2.8.0-RELEASE",
  "2.7.2-RELEASE"
]);
var ALLOW_INSTALLERS = /* @__PURE__ */ new Set([
  "v1.2-RELEASE",
  "26.10-BETA",
  "custom"
]);
var ALLOW_SOURCE_MODES = /* @__PURE__ */ new Set(["local", "download"]);
var ALLOW_MEDIA = /* @__PURE__ */ new Set(["iso", "memstick", "both"]);
var ALLOW_CONSOLE = /* @__PURE__ */ new Set(["vga", "serial", "both"]);
var ALLOW_PRIMARY = /* @__PURE__ */ new Set(["serial", "vga"]);
var ALLOW_BAUD = /* @__PURE__ */ new Set(["115200", "57600", "38400", "19200", "9600"]);
var ALLOW_COM = /* @__PURE__ */ new Set(["0x3f8", "0x2f8", "0x3e8", "0x2e8"]);
var ALLOW_MIRROR = /* @__PURE__ */ new Set(["srv", "custom"]);
var ALLOW_SIG = /* @__PURE__ */ new Set(["netgate-pubkey", "local-resign"]);
var ALLOW_PATCH = /* @__PURE__ */ new Set(["file-repo", "loopback-http"]);
var VOLUME_LABEL_RE = /^[A-Z0-9_]{1,32}$/;
var SHA256_RE = /^[a-fA-F0-9]{64}$/;
var SAFE_JOB_ID_RE = /^[a-f0-9-]{8,64}$/;
var jobs = /* @__PURE__ */ new Map();
var activeProcs = /* @__PURE__ */ new Map();
var downloadJobs = /* @__PURE__ */ new Map();
var activeDownloads = /* @__PURE__ */ new Map();
var jobEvents = new EventEmitter();
jobEvents.setMaxListeners(100);
var persistTimer = null;
function persistJobsNow() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    ensureDirSafe(OUTPUT_DIR);
    if (!isInsideDir(OUTPUT_DIR, JOBS_FILE)) return;
    const list = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_JOBS);
    const tmpFile = `${JOBS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(list, null, 2), { mode: 384 });
    fs.renameSync(tmpFile, JOBS_FILE);
  } catch {
  }
}
function schedulePersistJobs() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistJobsNow();
  }, 400);
}
function loadPersistedJobs() {
  try {
    if (!fs.existsSync(JOBS_FILE)) return;
    const raw = fs.readFileSync(JOBS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed.slice(0, MAX_JOBS)) {
      if (!item || typeof item !== "object" || !SAFE_JOB_ID_RE.test(String(item.id || ""))) {
        continue;
      }
      const job = item;
      if (job.status === "running" || job.status === "queued") {
        job.status = "failed";
        job.error = "Server restarted while build was in progress.";
        job.finishedAt = job.finishedAt || (/* @__PURE__ */ new Date()).toISOString();
      }
      const jobDir = path.resolve(OUTPUT_DIR, `build-${job.id}`);
      if (isInsideDir(OUTPUT_DIR, jobDir)) {
        job.outputs = collectOutputs(jobDir);
      }
      jobs.set(job.id, job);
    }
  } catch {
  }
}
function ensureDirSafe(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch {
  }
}
function isInsideDir(baseDir, candidate) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(candidate);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}
function isBareSafeFilename(name) {
  if (!name || name.length > 200) return false;
  if (name.includes("/") || name.includes("\\") || name.includes("..") || name.includes("\0")) {
    return false;
  }
  return /^[A-Za-z0-9._-]+$/.test(name);
}
function isPrivateOrLocalHost(hostname) {
  const lower = hostname.trim().toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }
  if (ipVer === 6) {
    if (lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) {
      return true;
    }
  }
  return false;
}
function checkTools() {
  return REQUIRED_TOOLS.map((tool) => {
    try {
      execFileSync("which", [tool.name], { stdio: "ignore" });
      return { name: tool.name, available: true, requiredFor: tool.requiredFor };
    } catch {
      return { name: tool.name, available: false, requiredFor: tool.requiredFor };
    }
  });
}
function isInstallerFilename(name) {
  const lower = name.toLowerCase();
  return lower.endsWith(".iso") || lower.endsWith(".iso.gz") || lower.endsWith(".img") || lower.endsWith(".img.gz");
}
function isAllowedNetgateHost(hostname) {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!lower || isPrivateOrLocalHost(lower)) return false;
  return lower === "netgate.com" || lower.endsWith(".netgate.com") || lower === "pfsense.org" || lower.endsWith(".pfsense.org");
}
function validateNetgateDownloadUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { error: "Installer download URL must be a valid HTTPS URL." };
  }
  if (parsed.protocol !== "https:") {
    return { error: "Automated installer downloads require https://." };
  }
  if (parsed.username || parsed.password) {
    return { error: "Installer download URL cannot include embedded credentials." };
  }
  if (!isAllowedNetgateHost(parsed.hostname)) {
    return {
      error: "Automated downloads only allow official netgate.com and pfsense.org hosts."
    };
  }
  return { parsed };
}
function listInstallersInDir(dirPath, source) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && isInstallerFilename(e.name) && isBareSafeFilename(e.name)).map((e) => {
      const full = path.resolve(dirPath, e.name);
      if (!isInsideDir(dirPath, full)) return null;
      const stat = fs.statSync(full);
      return {
        name: e.name,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        source
      };
    }).filter((item) => item !== null).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
function listInputInstallers() {
  const byName = /* @__PURE__ */ new Map();
  for (const item of listInstallersInDir(INSTALLER_CACHE_DIR, "cache")) {
    byName.set(item.name, item);
  }
  for (const item of listInstallersInDir(INPUT_DIR, "input")) {
    byName.set(item.name, item);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function resolveExistingInstallerPath(filename) {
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
function findMatchingInstallerForVersion(installerVersion) {
  const candidates = getInstallerCandidateFilenames(installerVersion);
  for (const name of candidates) {
    const inputCandidate = path.resolve(INPUT_DIR, name);
    if (isInsideDir(INPUT_DIR, inputCandidate) && fs.existsSync(inputCandidate)) {
      return { name, fullPath: inputCandidate, source: "input" };
    }
    const cacheCandidate = path.resolve(INSTALLER_CACHE_DIR, name);
    if (isInsideDir(INSTALLER_CACHE_DIR, cacheCandidate) && fs.existsSync(cacheCandidate)) {
      return { name, fullPath: cacheCandidate, source: "cache" };
    }
  }
  return null;
}
function safeUnlink(filePath) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
  }
}
async function computeFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve());
    stream.on("error", reject);
  });
  return hash.digest("hex");
}
function pruneOldDownloadJobs() {
  if (downloadJobs.size <= MAX_DOWNLOAD_JOBS) return;
  const sorted = [...downloadJobs.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  while (downloadJobs.size > MAX_DOWNLOAD_JOBS && sorted.length > 0) {
    const oldest = sorted.shift();
    if (!oldest) break;
    if (oldest.status === "downloading" || oldest.status === "verifying" || oldest.status === "decompressing" || oldest.status === "queued") {
      continue;
    }
    downloadJobs.delete(oldest.id);
  }
}
async function fetchNetgateWithRedirects(initialUrl, signal) {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_DOWNLOAD_REDIRECTS; hop += 1) {
    const response = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": "pfSense-Offline-Builder/1.0"
      }
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`Redirect response (${response.status}) was missing a Location header.`);
      }
      if (hop === MAX_DOWNLOAD_REDIRECTS) {
        throw new Error("Too many redirects while contacting the Netgate mirror.");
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
  throw new Error("Exceeded maximum redirect hops.");
}
async function runInstallerDownloadJob(job, initialUrl, expectedSha256, controller) {
  ensureDirSafe(INSTALLER_CACHE_DIR);
  const isGzip = initialUrl.pathname.toLowerCase().endsWith(".gz");
  const finalIsoPath = path.resolve(INSTALLER_CACHE_DIR, job.filename);
  const tempDownloadPath = path.resolve(
    INSTALLER_CACHE_DIR,
    `${job.filename}.${job.id}.part${isGzip ? ".gz" : ""}`
  );
  const tempIsoPath = path.resolve(INSTALLER_CACHE_DIR, `${job.filename}.${job.id}.tmp`);
  if (!isInsideDir(INSTALLER_CACHE_DIR, finalIsoPath) || !isInsideDir(INSTALLER_CACHE_DIR, tempDownloadPath) || !isInsideDir(INSTALLER_CACHE_DIR, tempIsoPath)) {
    job.status = "failed";
    job.error = "Resolved installer target path fell outside the cache directory.";
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    activeDownloads.delete(job.id);
    return;
  }
  try {
    job.status = "downloading";
    const response = await fetchNetgateWithRedirects(initialUrl, controller.signal);
    if (!response.ok) {
      if (response.status === 403 || response.status === 404) {
        throw new Error(
          `Netgate mirror returned HTTP ${response.status} for ${path.basename(initialUrl.pathname)}. If this release requires free Netgate Store checkout, download the ISO manually and place it in ./input-isos.`
        );
      }
      throw new Error(`Netgate mirror returned HTTP ${response.status} ${response.statusText}.`);
    }
    const contentLengthHeader = response.headers.get("content-length");
    const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(parsedLength) && parsedLength > 0) {
      if (parsedLength > MAX_INSTALLER_DOWNLOAD_BYTES) {
        throw new Error("Remote installer file exceeds the 2 GB safety limit.");
      }
      job.totalBytes = parsedLength;
    }
    if (!response.body) {
      throw new Error("Response body was empty.");
    }
    const archiveHash = crypto.createHash("sha256");
    const fileStream = fs.createWriteStream(tempDownloadPath, { mode: 420 });
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        job.bytesDownloaded += value.byteLength;
        if (job.bytesDownloaded > MAX_INSTALLER_DOWNLOAD_BYTES) {
          throw new Error("Download exceeded the 2 GB safety limit.");
        }
        if (job.totalBytes && job.totalBytes > 0) {
          job.percent = Math.min(99, Math.round(job.bytesDownloaded / job.totalBytes * 100));
        }
        archiveHash.update(value);
        if (!fileStream.write(value)) {
          await new Promise((resolve, reject) => {
            const onDrain = () => {
              cleanup();
              resolve();
            };
            const onError = (err) => {
              cleanup();
              reject(err);
            };
            const cleanup = () => {
              fileStream.off("drain", onDrain);
              fileStream.off("error", onError);
            };
            fileStream.on("drain", onDrain);
            fileStream.on("error", onError);
          });
        }
      }
      await new Promise((resolve, reject) => {
        fileStream.end(() => resolve());
        fileStream.on("error", reject);
      });
    } finally {
      reader.releaseLock();
      if (!fileStream.closed) {
        fileStream.destroy();
      }
    }
    const archiveDigest = archiveHash.digest("hex");
    if (isGzip) {
      job.status = "decompressing";
      await pipeline(
        fs.createReadStream(tempDownloadPath),
        zlib.createGunzip(),
        fs.createWriteStream(tempIsoPath, { mode: 420 }),
        { signal: controller.signal }
      );
      safeUnlink(tempDownloadPath);
    } else {
      fs.renameSync(tempDownloadPath, tempIsoPath);
    }
    job.status = "verifying";
    const finalDigest = isGzip ? await computeFileSha256(tempIsoPath) : archiveDigest;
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
    job.status = "completed";
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
  } catch (err) {
    safeUnlink(tempDownloadPath);
    safeUnlink(tempIsoPath);
    if (controller.signal.aborted || job.status === "cancelled") {
      job.status = "cancelled";
      job.error = "Download cancelled by user.";
    } else {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "Download failed unexpectedly.";
    }
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
  } finally {
    activeDownloads.delete(job.id);
    pruneOldDownloadJobs();
  }
}
function sanitizeBuildPayload(raw) {
  if (!raw || typeof raw !== "object") {
    return { dryRun: true, error: "Request body must be a JSON object." };
  }
  const body = raw;
  const cfgRaw = body.config && typeof body.config === "object" ? body.config : body;
  const dryRun = body.dryRun === true;
  const version = String(cfgRaw.version ?? DEFAULT_CONFIG.version);
  if (!ALLOW_VERSIONS.has(version)) {
    return { dryRun, error: `Unsupported pfSense version: ${version}` };
  }
  const installerVersion = String(
    cfgRaw.installerVersion ?? DEFAULT_CONFIG.installerVersion
  );
  if (!ALLOW_INSTALLERS.has(installerVersion)) {
    return { dryRun, error: `Unsupported installer version: ${installerVersion}` };
  }
  const mediaFormat = String(cfgRaw.mediaFormat ?? DEFAULT_CONFIG.mediaFormat);
  if (!ALLOW_MEDIA.has(mediaFormat)) {
    return { dryRun, error: `Unsupported media format: ${mediaFormat}` };
  }
  const consoleMode = String(cfgRaw.consoleMode ?? DEFAULT_CONFIG.consoleMode);
  if (!ALLOW_CONSOLE.has(consoleMode)) {
    return { dryRun, error: `Unsupported console mode: ${consoleMode}` };
  }
  const primaryConsole = String(
    cfgRaw.primaryConsole ?? DEFAULT_CONFIG.primaryConsole
  );
  if (!ALLOW_PRIMARY.has(primaryConsole)) {
    return { dryRun, error: `Unsupported primary console: ${primaryConsole}` };
  }
  const baudRate = String(cfgRaw.baudRate ?? DEFAULT_CONFIG.baudRate);
  if (!ALLOW_BAUD.has(baudRate)) {
    return { dryRun, error: `Unsupported baud rate: ${baudRate}` };
  }
  const comPort = String(cfgRaw.comPort ?? DEFAULT_CONFIG.comPort);
  if (!ALLOW_COM.has(comPort)) {
    return { dryRun, error: `Unsupported COM port: ${comPort}` };
  }
  const mirrorMode = String(cfgRaw.mirrorMode ?? DEFAULT_CONFIG.mirrorMode);
  if (!ALLOW_MIRROR.has(mirrorMode)) {
    return { dryRun, error: `Unsupported mirror mode: ${mirrorMode}` };
  }
  let customMirrorUrl = String(cfgRaw.customMirrorUrl ?? "").trim();
  if (mirrorMode === "custom") {
    let parsed;
    try {
      parsed = new URL(customMirrorUrl);
    } catch {
      return { dryRun, error: "Custom mirror URL must be a valid HTTP or HTTPS URL." };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { dryRun, error: "Custom mirror URL must use http:// or https://." };
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return { dryRun, error: "Custom mirror URL cannot target local or private network addresses." };
    }
    customMirrorUrl = parsed.toString().replace(/\/$/, "");
  }
  const signatureMode = String(
    cfgRaw.signatureMode ?? DEFAULT_CONFIG.signatureMode
  );
  if (!ALLOW_SIG.has(signatureMode)) {
    return { dryRun, error: `Unsupported signature mode: ${signatureMode}` };
  }
  const patchStrategy = String(
    cfgRaw.patchStrategy ?? DEFAULT_CONFIG.patchStrategy
  );
  if (!ALLOW_PATCH.has(patchStrategy)) {
    return { dryRun, error: `Unsupported patch strategy: ${patchStrategy}` };
  }
  const volumeLabel = String(cfgRaw.volumeLabel ?? DEFAULT_CONFIG.volumeLabel).trim();
  if (!VOLUME_LABEL_RE.test(volumeLabel)) {
    return { dryRun, error: "Volume label must be 1\u201332 uppercase letters, digits, or underscores." };
  }
  const installerSha256 = String(cfgRaw.installerSha256 ?? "").trim();
  if (installerSha256 && !SHA256_RE.test(installerSha256)) {
    return { dryRun, error: "Installer SHA256 must be 64 hexadecimal characters." };
  }
  const installerSourceMode = String(
    cfgRaw.installerSourceMode ?? DEFAULT_CONFIG.installerSourceMode
  );
  if (!ALLOW_SOURCE_MODES.has(installerSourceMode)) {
    return { dryRun, error: `Unsupported installer source mode: ${installerSourceMode}` };
  }
  let installerDownloadUrl = String(
    cfgRaw.installerDownloadUrl ?? DEFAULT_CONFIG.installerDownloadUrl
  ).trim();
  if (installerSourceMode === "download") {
    const urlCheck = validateNetgateDownloadUrl(installerDownloadUrl);
    if (!urlCheck.parsed || urlCheck.error) {
      return {
        dryRun,
        error: urlCheck.error || "Installer download URL must be a valid HTTPS Netgate/pfSense URL."
      };
    }
    installerDownloadUrl = urlCheck.parsed.toString();
  }
  const defaultInstallerIso = installerVersion === "26.10-BETA" ? INSTALLER_FILENAMES["26.10-BETA"] : INSTALLER_FILENAMES["v1.2-RELEASE"];
  const requestedIso = String(body.installerFile ?? defaultInstallerIso).trim();
  if (installerSourceMode === "local") {
    if (!isBareSafeFilename(requestedIso) || !isInstallerFilename(requestedIso)) {
      return {
        dryRun,
        error: "Selected installer filename must be a plain .iso, .iso.gz, .img, or .img.gz filename inside the input directory."
      };
    }
  }
  let configXmlContent;
  const embedConfigXml = cfgRaw.embedConfigXml === true;
  if (embedConfigXml && typeof body.configXmlContent === "string" && body.configXmlContent.trim()) {
    const xml = body.configXmlContent;
    if (Buffer.byteLength(xml, "utf8") > MAX_CONFIG_XML_BYTES) {
      return { dryRun, error: "Embedded config.xml exceeds the 256 KB size limit." };
    }
    if (xml.includes("\0") || !/<pfsense[\s>]/i.test(xml)) {
      return { dryRun, error: "Embedded config.xml must be a valid pfSense XML file containing <pfsense>." };
    }
    configXmlContent = xml;
  }
  const config = {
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
    hostOs: "linux",
    mirrorMode,
    customMirrorUrl,
    signatureMode,
    patchStrategy,
    fullRepoMirror: cfgRaw.fullRepoMirror !== false,
    includeBaseDebug: cfgRaw.includeBaseDebug === true,
    embedConfigXml: Boolean(configXmlContent),
    configXmlPath: configXmlContent ? "config.xml" : "",
    volumeLabel,
    outputDir: OUTPUT_DIR,
    cacheDir: CACHE_DIR,
    memstickSizeMb: Number.isFinite(Number(cfgRaw.memstickSizeMb)) ? Math.max(1024, Math.min(32768, Math.round(Number(cfgRaw.memstickSizeMb)))) : DEFAULT_CONFIG.memstickSizeMb,
    persistConsoleOnTarget: cfgRaw.persistConsoleOnTarget !== false,
    enableOnlineFallback: cfgRaw.enableOnlineFallback === true,
    interactivePrompts: false,
    standaloneSingleFile: true
  };
  return {
    config,
    dryRun,
    installerFilename: isBareSafeFilename(requestedIso) ? requestedIso : defaultInstallerIso,
    configXmlContent
  };
}
function appendLog(job, line) {
  const clean = line.replace(/\r/g, "");
  if (!clean) return;
  job.logs.push(clean);
  if (job.logs.length > MAX_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
  }
  jobEvents.emit(`log:${job.id}`, clean);
  schedulePersistJobs();
}
function emitJobStatus(job) {
  jobEvents.emit(`status:${job.id}`, {
    status: job.status,
    exitCode: job.exitCode,
    error: job.error,
    finishedAt: job.finishedAt,
    outputs: job.outputs
  });
  persistJobsNow();
}
function collectAllCompiledArtifacts() {
  const results = [];
  try {
    const entries = fs.readdirSync(OUTPUT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith("build-")) continue;
      const jobId = entry.name.slice("build-".length);
      if (!SAFE_JOB_ID_RE.test(jobId)) continue;
      const jobDir = path.resolve(OUTPUT_DIR, entry.name);
      if (!isInsideDir(OUTPUT_DIR, jobDir)) continue;
      const job = jobs.get(jobId);
      const files = fs.readdirSync(jobDir, { withFileTypes: true });
      for (const f of files) {
        if (!f.isFile() || !isBareSafeFilename(f.name)) continue;
        if (!f.name.endsWith(".iso") && !f.name.endsWith(".img") && f.name !== "SHA256SUMS") {
          continue;
        }
        const full = path.resolve(jobDir, f.name);
        if (!isInsideDir(jobDir, full)) continue;
        const stat = fs.statSync(full);
        results.push({
          jobId,
          filename: f.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          downloadUrl: `/api/builds/${jobId}/download/${encodeURIComponent(f.name)}`,
          version: job?.config.version,
          mediaFormat: job?.config.mediaFormat,
          consoleMode: job?.config.consoleMode,
          createdAt: job?.createdAt
        });
      }
    }
  } catch {
  }
  return results.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}
function collectOutputs(jobDir) {
  try {
    const entries = fs.readdirSync(jobDir, { withFileTypes: true });
    return entries.filter(
      (e) => e.isFile() && (e.name.endsWith(".iso") || e.name.endsWith(".img") || e.name === "SHA256SUMS")
    ).map((e) => {
      const stat = fs.statSync(path.join(jobDir, e.name));
      return { name: e.name, sizeBytes: stat.size };
    }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
function pruneOldJobs() {
  if (jobs.size <= MAX_JOBS) return;
  const sorted = [...jobs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  while (jobs.size > MAX_JOBS && sorted.length > 0) {
    const oldest = sorted.shift();
    if (!oldest || oldest.status === "running") continue;
    jobs.delete(oldest.id);
  }
}
ensureDirSafe(INPUT_DIR);
ensureDirSafe(CACHE_DIR);
ensureDirSafe(INSTALLER_CACHE_DIR);
ensureDirSafe(OUTPUT_DIR);
loadPersistedJobs();
var app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "512kb" }));
app.get("/api/health", (_req, res) => {
  const tools = checkTools();
  const missingTools = tools.filter((t) => CORE_TOOL_NAMES.has(t.name) && !t.available).map((t) => t.name);
  const inDocker = fs.existsSync("/.dockerenv");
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
    installers: listInputInstallers()
  });
});
app.get("/api/installers", (_req, res) => {
  res.json({
    inputDir: INPUT_DIR,
    installerCacheDir: INSTALLER_CACHE_DIR,
    installers: listInputInstallers()
  });
});
app.get("/api/installers/downloads", (_req, res) => {
  const downloads = [...downloadJobs.values()].sort(
    (a, b) => b.startedAt.localeCompare(a.startedAt)
  );
  res.json({ downloads });
});
app.get("/api/installers/downloads/:id", (req, res) => {
  const id = String(req.params.id || "");
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: "Invalid download ID." });
    return;
  }
  const job = downloadJobs.get(id);
  if (!job) {
    res.status(404).json({ error: "Download job not found." });
    return;
  }
  res.json(job);
});
app.post("/api/installers/download", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const version = String(body.version ?? DEFAULT_CONFIG.version);
  if (!ALLOW_VERSIONS.has(version)) {
    res.status(400).json({ error: `Unsupported pfSense version: ${version}` });
    return;
  }
  const releaseSpec = getInstallerSpecForVersion(version);
  const installerVersion = String(
    body.installerVersion ?? releaseSpec.installerVersion
  );
  if (!ALLOW_INSTALLERS.has(installerVersion)) {
    res.status(400).json({ error: `Unsupported installer version: ${installerVersion}` });
    return;
  }
  const rawUrl = String(body.url ?? releaseSpec.downloadUrl).trim();
  const urlCheck = validateNetgateDownloadUrl(rawUrl);
  if (!urlCheck.parsed || urlCheck.error) {
    res.status(400).json({ error: urlCheck.error || "Invalid download URL." });
    return;
  }
  const sha256 = String(body.sha256 ?? "").trim();
  if (sha256 && !SHA256_RE.test(sha256)) {
    res.status(400).json({ error: "SHA256 must be exactly 64 hexadecimal characters." });
    return;
  }
  const pathBase = path.basename(urlCheck.parsed.pathname);
  const derivedName = pathBase.toLowerCase().endsWith(".iso.gz") ? pathBase.slice(0, -3) : pathBase.toLowerCase().endsWith(".iso") ? pathBase : releaseSpec.filename;
  const filename = isBareSafeFilename(derivedName) && derivedName.toLowerCase().endsWith(".iso") ? derivedName : releaseSpec.filename;
  const existingActive = [...downloadJobs.values()].find(
    (j) => j.filename === filename && j.url === urlCheck.parsed.toString() && (j.status === "queued" || j.status === "downloading" || j.status === "decompressing" || j.status === "verifying")
  );
  if (existingActive) {
    res.status(200).json(existingActive);
    return;
  }
  const job = {
    id: crypto.randomUUID(),
    version,
    installerVersion,
    filename,
    url: urlCheck.parsed.toString(),
    status: "queued",
    bytesDownloaded: 0,
    totalBytes: null,
    percent: null,
    startedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  downloadJobs.set(job.id, job);
  const controller = new AbortController();
  activeDownloads.set(job.id, controller);
  void runInstallerDownloadJob(job, urlCheck.parsed, sha256, controller);
  res.status(202).json(job);
});
app.post("/api/installers/downloads/:id/cancel", (req, res) => {
  const id = String(req.params.id || "");
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: "Invalid download ID." });
    return;
  }
  const job = downloadJobs.get(id);
  if (!job) {
    res.status(404).json({ error: "Download job not found." });
    return;
  }
  const controller = activeDownloads.get(id);
  if (controller) {
    job.status = "cancelled";
    controller.abort();
  }
  res.json(job);
});
app.get("/api/artifacts", (_req, res) => {
  res.json({
    outputDir: OUTPUT_DIR,
    artifacts: collectAllCompiledArtifacts()
  });
});
app.get("/api/builds", (_req, res) => {
  const list = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ builds: list });
});
app.get("/api/builds/:id", (req, res) => {
  const id = String(req.params.id || "");
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: "Invalid build ID." });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: "Build job not found." });
    return;
  }
  res.json(job);
});
app.get("/api/builds/:id/stream", (req, res) => {
  const id = String(req.params.id || "");
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: "Invalid build ID." });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: "Build job not found." });
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const sendEvent = (event, data) => {
    res.write(`event: ${event}
data: ${JSON.stringify(data)}

`);
  };
  sendEvent("snapshot", {
    id: job.id,
    status: job.status,
    logs: job.logs,
    outputs: job.outputs,
    exitCode: job.exitCode,
    error: job.error,
    finishedAt: job.finishedAt
  });
  if (job.status !== "running" && job.status !== "queued") {
    res.end();
    return;
  }
  const onLog = (line) => sendEvent("log", { line });
  const onStatus = (payload) => {
    sendEvent("status", payload);
    if (payload.status !== "running" && payload.status !== "queued") {
      cleanup();
      res.end();
    }
  };
  const keepAlive = setInterval(() => {
    res.write(": ping\n\n");
  }, 15e3);
  const cleanup = () => {
    clearInterval(keepAlive);
    jobEvents.off(`log:${id}`, onLog);
    jobEvents.off(`status:${id}`, onStatus);
  };
  jobEvents.on(`log:${id}`, onLog);
  jobEvents.on(`status:${id}`, onStatus);
  req.on("close", cleanup);
});
app.post("/api/builds", (req, res) => {
  const parsed = sanitizeBuildPayload(req.body);
  if (!parsed.config || !parsed.installerFilename || parsed.error) {
    res.status(400).json({ error: parsed.error || "Invalid build request." });
    return;
  }
  const { config, dryRun, installerFilename, configXmlContent } = parsed;
  const existingLocalIso = resolveExistingInstallerPath(installerFilename);
  const fallbackIso = path.resolve(INPUT_DIR, installerFilename);
  if (!isInsideDir(INPUT_DIR, fallbackIso)) {
    res.status(400).json({ error: "Invalid installer path." });
    return;
  }
  const matchedAnyInstaller = findMatchingInstallerForVersion(config.installerVersion);
  const resolvedIso = existingLocalIso ?? matchedAnyInstaller?.fullPath ?? fallbackIso;
  const existingCachedForDownload = config.installerSourceMode === "download" ? matchedAnyInstaller?.fullPath ?? resolveExistingInstallerPath(getInstallerSpecForVersion(config.version).filename) : null;
  if (!dryRun) {
    const runningReal = [...jobs.values()].some((j) => j.status === "running" && !j.dryRun);
    if (runningReal) {
      res.status(409).json({ error: "Another full image build is already running. Cancel it or wait until it finishes." });
      return;
    }
    const tools = checkTools();
    const missing = tools.filter((t) => CORE_TOOL_NAMES.has(t.name) && !t.available).map((t) => t.name);
    if (missing.length > 0) {
      res.status(503).json({
        error: `Missing container build tools: ${missing.join(", ")}. Run this app inside the provided Docker image to compile full offline images.`
      });
      return;
    }
    if (config.installerSourceMode === "local" && !existingLocalIso && !matchedAnyInstaller) {
      const availableList = listInputInstallers().map((i) => i.name);
      const foundNote = availableList.length ? ` Found: ${availableList.join(", ")}.` : " No .iso, .iso.gz, .img, or .img.gz images were detected yet.";
      res.status(400).json({
        error: `Installer image "${installerFilename}" was not found in ${INPUT_DIR} or ${INSTALLER_CACHE_DIR}.${foundNote} Place the installer file in ./input-isos or switch to Auto-Download URL.`
      });
      return;
    }
  }
  const id = crypto.randomUUID();
  const jobDir = path.resolve(OUTPUT_DIR, `build-${id}`);
  if (!isInsideDir(OUTPUT_DIR, jobDir)) {
    res.status(500).json({ error: "Invalid job output path." });
    return;
  }
  ensureDirSafe(jobDir);
  let stagedConfigXmlPath = "";
  if (configXmlContent) {
    stagedConfigXmlPath = path.resolve(jobDir, "config.xml");
    if (!isInsideDir(jobDir, stagedConfigXmlPath)) {
      res.status(400).json({ error: "Invalid config.xml target path." });
      return;
    }
    fs.writeFileSync(stagedConfigXmlPath, configXmlContent, { mode: 384 });
  }
  const jobConfig = {
    ...config,
    installerPath: resolvedIso,
    configXmlPath: stagedConfigXmlPath ? "config.xml" : "",
    cacheDir: CACHE_DIR,
    outputDir: jobDir
  };
  const scriptPath = path.join(jobDir, "build-offline-pfsense.sh");
  const scriptContent = generateBuildScript(jobConfig);
  fs.writeFileSync(scriptPath, scriptContent, { mode: 493 });
  const job = {
    id,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    startedAt: (/* @__PURE__ */ new Date()).toISOString(),
    status: "running",
    dryRun,
    hasConfigXml: Boolean(stagedConfigXmlPath),
    config: jobConfig,
    logs: [`[server] Job ${id} started (${dryRun ? "dry-run" : "full offline compile"})`],
    outputs: []
  };
  jobs.set(id, job);
  pruneOldJobs();
  persistJobsNow();
  const args = [
    scriptPath,
    "--non-interactive",
    "--yes",
    "-r",
    jobConfig.version,
    "--installer",
    jobConfig.installerVersion,
    "-m",
    jobConfig.mediaFormat,
    "-c",
    jobConfig.consoleMode,
    "-p",
    jobConfig.primaryConsole,
    "-b",
    jobConfig.baudRate,
    "--com-port",
    jobConfig.comPort,
    "--mirror-mode",
    jobConfig.mirrorMode,
    "--sig-mode",
    jobConfig.signatureMode,
    "--patch-strategy",
    jobConfig.patchStrategy,
    jobConfig.fullRepoMirror ? "--full-mirror" : "--base-only",
    jobConfig.persistConsoleOnTarget ? "--persist-console" : "--no-persist-console",
    "--cache-dir",
    CACHE_DIR,
    "-v",
    jobConfig.volumeLabel,
    "-o",
    jobDir
  ];
  if (jobConfig.installerSourceMode === "download") {
    if (existingCachedForDownload) {
      appendLog(job, `[server] Reusing cached installer ISO: ${existingCachedForDownload}`);
      args.push("-i", existingCachedForDownload);
    } else {
      args.push("--installer-url", jobConfig.installerDownloadUrl);
    }
  } else {
    args.push("-i", resolvedIso);
  }
  if (jobConfig.installerSha256) {
    args.push("--sha256", jobConfig.installerSha256);
  }
  if (stagedConfigXmlPath) {
    args.push("--config-xml", stagedConfigXmlPath);
  }
  if (jobConfig.mirrorMode === "custom" && jobConfig.customMirrorUrl) {
    args.push("--mirror-url", jobConfig.customMirrorUrl);
  }
  if (jobConfig.includeBaseDebug) {
    args.push("--debug");
  }
  if (jobConfig.enableOnlineFallback) {
    args.push("--online-fallback");
  }
  if (dryRun) {
    args.push("--dry-run");
  }
  const child = spawn("bash", args, { shell: false, cwd: jobDir });
  activeProcs.set(id, child);
  child.stdout.on("data", (chunk) => {
    for (const line of chunk.toString("utf8").split("\n")) {
      appendLog(job, line);
    }
  });
  child.stderr.on("data", (chunk) => {
    for (const line of chunk.toString("utf8").split("\n")) {
      appendLog(job, line);
    }
  });
  child.on("error", (err) => {
    activeProcs.delete(id);
    job.status = "failed";
    job.error = err.message;
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    appendLog(job, `[server] Process error: ${err.message}`);
    emitJobStatus(job);
  });
  child.on("close", (code) => {
    activeProcs.delete(id);
    job.exitCode = code;
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (job.status === "cancelled") {
      appendLog(job, "[server] Build cancelled.");
      emitJobStatus(job);
      return;
    }
    if (code === 0) {
      job.status = "completed";
      job.outputs = collectOutputs(jobDir);
      appendLog(job, `[server] Completed with exit code 0.`);
    } else {
      job.status = "failed";
      job.error = `Build script exited with code ${code ?? "unknown"}.`;
      appendLog(job, `[server] Failed with exit code ${code ?? "unknown"}.`);
    }
    emitJobStatus(job);
  });
  res.status(202).json(job);
});
app.post("/api/builds/:id/cancel", (req, res) => {
  const id = String(req.params.id || "");
  if (!SAFE_JOB_ID_RE.test(id)) {
    res.status(400).json({ error: "Invalid build ID." });
    return;
  }
  const job = jobs.get(id);
  if (!job) {
    res.status(404).json({ error: "Build job not found." });
    return;
  }
  const proc = activeProcs.get(id);
  if (proc && job.status === "running") {
    job.status = "cancelled";
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    proc.kill("SIGTERM");
    appendLog(job, "[server] Cancellation signal sent.");
    emitJobStatus(job);
    res.json(job);
    return;
  }
  res.json(job);
});
app.get("/api/builds/:id/download/:filename", (req, res) => {
  const id = String(req.params.id || "");
  const filename = String(req.params.filename || "");
  if (!SAFE_JOB_ID_RE.test(id) || !isBareSafeFilename(filename)) {
    res.status(400).json({ error: "Invalid download request." });
    return;
  }
  if (!filename.endsWith(".iso") && !filename.endsWith(".img") && filename !== "SHA256SUMS") {
    res.status(400).json({ error: "Only .iso, .img, and SHA256SUMS files can be downloaded." });
    return;
  }
  const jobDir = path.resolve(OUTPUT_DIR, `build-${id}`);
  const filePath = path.resolve(jobDir, filename);
  if (!isInsideDir(OUTPUT_DIR, jobDir) || !isInsideDir(jobDir, filePath)) {
    res.status(400).json({ error: "Invalid file path." });
    return;
  }
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "Artifact not found." });
    return;
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.download(filePath, filename);
});
async function startServer() {
  if (NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = [
      path.join(APP_ROOT, "dist"),
      path.join(__dirname, "dist"),
      path.resolve(process.cwd(), "dist")
    ].find((candidate) => fs.existsSync(path.join(candidate, "index.html"))) ?? path.join(APP_ROOT, "dist");
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`pfSense Offline Builder server listening on http://0.0.0.0:${PORT} (${NODE_ENV})`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
