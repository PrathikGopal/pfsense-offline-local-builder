# Fully offline install Builder

A local Docker-based builder for compiling **fully offline pfSense installer media** (bootable hybrid **ISO** and **USB memstick `.img`** images, plus `SHA256SUMS`) for **pfSense CE 2.9.2-RELEASE** and **pfSense 26.10-BETA (Unified pkgbase)**.

It pairs an Express backend (`server.ts`) and React + Vite web UI with a containerized Linux packaging toolchain so you can mirror official package repositories, extract Netgate Installer images (`.iso`, `.iso.gz`, `.img`, `.img.gz`), stream live build logs, and download completed media artifacts locally on **port `2610`**. Standalone CLI script export (`build-offline-pfsense.sh` or the 6-file bundle) remains available as an optional secondary workflow.

---

## Preview

![Fully offline install Builder — Main Builder, Live Log & Toolchain](public/assets/examples/docker-tab.png)

| Build Presets & Templates | Setup, QEMU & Flashing Guide |
| :---: | :---: |
| ![Build Presets and Reference Templates](public/assets/examples/presets-section.png) | ![Setup, Verification and Deployment Guide](public/assets/examples/guide-tab.png) |

---

## Quick Start (Docker Compose — Recommended)

### 1. Create a Project Folder & `docker-compose.yml`

No repository clone is required to use the pre-built image from GitHub Container Registry (`ghcr.io/prathikgopal/pfsense-offline-local-builder:latest`):

```bash
mkdir -p pfsense-offline-builder/{input-isos,repo-cache,output-media}
cd pfsense-offline-builder
```

Save the following as `docker-compose.yml`:

```yaml
services:
  pfsense-offline-builder:
    image: ghcr.io/prathikgopal/pfsense-offline-local-builder:latest
    container_name: pfsense-offline-builder
    ports:
      - "2610:2610"
    environment:
      - NODE_ENV=production
      - PORT=2610
      - INPUT_DIR=/data/input
      - CACHE_DIR=/data/cache
      - OUTPUT_DIR=/data/output
    volumes:
      - ./input-isos:/data/input:ro
      - ./repo-cache:/data/cache
      - ./output-media:/data/output
    restart: unless-stopped
```

### 2. Start with Docker Compose

```bash
docker compose pull && docker compose up -d
```

Follow live container and build output:

```bash
docker compose logs -f pfsense-offline-builder
```

Open the web UI at:

```text
http://localhost:2610
```

> **Building from source instead?** Clone the repository (`git clone https://github.com/PrathikGopal/pfsense-offline-local-builder.git`), create `input-isos`, `repo-cache`, and `output-media`, and run `docker compose up -d --build`. Pushes to `main` and `v*` tags automatically rebuild and publish updated images via `.github/workflows/docker-publish.yml`.

### 3. Provide a Base Netgate Installer (Optional Manual Placement)

Place your base installer image inside `./input-isos` (auto-detected every 4 seconds by the web UI):

- **pfSense CE 2.9.2-RELEASE**: `netgate-installer-v1.2-RELEASE-amd64.iso`, `.iso.gz`, `.img`, or `.img.gz`
- **pfSense 26.10-BETA**: `netgate-installer-26.10-BETA-amd64.iso`, `.iso.gz`, `.img`, or `.img.gz`

> Direct downloads for `v1.2-RELEASE` and `26.10-BETA` from `atxfiles.netgate.com` may return `403`/`404` or require free checkout from the Netgate Store at `https://shop.netgate.com/products/netgate-installer`. When direct downloads are restricted, download the image manually into `./input-isos` and select **Local ISO / IMG** in the UI.

### 4. Verify Generated Artifacts

Completed images appear directly under **Compiled Media Ready** on the **Docker** tab and are written to `./output-media/pfSense-<release>-<media>-<console>-<timestamp>-<shortId>/`:

```bash
ls -lh output-media/pfSense-*/
(cd output-media/pfSense-* && sha256sum -c SHA256SUMS)
```

### Alternative: Single `docker run` Command

```bash
docker run -d --name pfsense-offline-builder -p 2610:2610 \
  -v ./input-isos:/data/input:ro \
  -v ./repo-cache:/data/cache \
  -v ./output-media:/data/output \
  --restart unless-stopped \
  ghcr.io/prathikgopal/pfsense-offline-local-builder:latest
```

---

## Volumes & Runtime Toolchain

### Mounted Volumes (`docker-compose.yml`)

| Host Path | Container Path | Mode | Purpose |
| :--- | :--- | :--- | :--- |
| `./input-isos` | `/data/input` | Read-only (`ro`) | Pre-downloaded Netgate Installer base images (`.iso`, `.iso.gz`, `.img`, `.img.gz`) |
| `./repo-cache` | `/data/cache` | Read-write | Persistent mirror of downloaded `pkg`/`pkgbase` repositories and cached installer downloads (`repo-cache/installers`) reused across rebuilds |
| `./output-media` | `/data/output` | Read-write | Per-build working directories, compiled `.iso` / `.img` images, `SHA256SUMS`, and persisted job history (`.jobs.json`) |

### Container Runtime Toolchain (`Dockerfile`)

The runtime image (`node:22-bookworm-slim`) installs:

- **Shell & Network**: `bash`, `bsdmainutils`, `ca-certificates`, `coreutils`, `curl`, `dnsutils`, `wget`
- **Scripting & Metadata**: `python3`, `jq`, `rsync`, `tar`
- **Archive & Compression**: `gzip`, `p7zip-full`, `xz-utils`, `zstd`
- **ISO / Memstick / Partitioning**: `xorriso`, `sleuthkit` (`mmls`, `tsk_recover`), `squashfs-tools`, `gdisk` (`sgdisk`), `dosfstools`, `mtools` (`mcopy`)

`sleuthkit` (`mmls` + `tsk_recover`) allows unprivileged extraction of FreeBSD UFS1/UFS2 root filesystems from `.img` memstick images inside Docker without `--privileged` or kernel loop mounts.

### Environment Variables

| Variable | Default (Docker) | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Runs Express serving the built `dist/` bundle |
| `PORT` | `2610` | HTTP port exposed by the container (`3000` in Vite dev preview) |
| `INPUT_DIR` | `/data/input` | Base Netgate Installer directory |
| `CACHE_DIR` | `/data/cache` | Persistent repository and installer cache directory |
| `OUTPUT_DIR` | `/data/output` | Output directory for compiled media and job history |

---

## Build Options & Persistence

All options selected in the **Builder** or **Docker** tab flow directly into the server-side build runner:

- **Target Releases**:
  - `2.9.2-RELEASE` (uses `netgate-installer-v1.2-RELEASE-amd64` and `core` + `main` pkg repositories)
  - `26.10-BETA` (uses `netgate-installer-26.10-BETA-amd64` and unified `pkgbase` repository)
- **Installer Source**:
  - **Local ISO / IMG**: Auto-scans `./input-isos` (read-only) and `./repo-cache/installers` every 4 seconds for matching `.iso`, `.iso.gz`, `.img`, or `.img.gz` images.
  - **Auto-Download URL**: HTTPS-only downloader restricted to `*.netgate.com` / `*.pfsense.org` with manual redirect validation, `.iso`/`.iso.gz`/`.img`/`.img.gz` handling, 2 GB size cap, cancel support, and optional 64-char SHA256 verification.
- **Media Format**: `ISO` (`.iso`), `IMG` (`.img`), or `Both`.
- **Console Mode**:
  - `VGA`, `Serial`, or `Dual`
  - Configurable **Baud Rate** (`9600`, `19200`, `38400`, `57600`, `115200`) and **COM Port** (`COM1`–`COM4`)
  - **Persist console on target**: writes `/boot/loader.conf.local` and updates `/etc/ttys` on the installed system so serial/dual console settings survive first boot and upgrades.
- **Full Repo Mirroring**: Mirrors the complete official `pkg`/`pkgbase` repository into `./repo-cache` (~1.3–1.8 GB on first run; checksum-verified and reused on subsequent builds).
- **Optional `config.xml` Embedding**: Attach a `config.xml` (max 256 KB, kept in memory per session and staged securely per build job) for unattended restore during installation.
- **Dry-Run vs. Full Offline Compile**: Toggle between a plan/validation check (**Dry-Run**) and a full repository mirror + media build (**Full Offline Compile**).
- **Live Logs, Job History & Cancellation**: Live stdout/stderr streams over Server-Sent Events (`/api/builds/:id/stream`), job status persists across refreshes in `output-media/.jobs.json`, and active builds or downloads can be cancelled directly from the UI.

### Optional CLI Script Export

Use **Download Script** on the Docker tab to save `build-offline-pfsense.sh`, or **Download full 6-file bundle instead** on the Builder tab, to run the exact same configuration directly on Linux or FreeBSD:

```bash
chmod +x build-offline-pfsense.sh
./build-offline-pfsense.sh --dry-run
```

---

## Backend API Endpoints

| Method & Path | Description |
| :--- | :--- |
| `GET /api/health` | Container status, detected toolchain availability, and discovered installers |
| `GET /api/installers` | List local installer images in `INPUT_DIR` and `repo-cache/installers` |
| `POST /api/installers/download` | Start an automated HTTPS installer download into `repo-cache/installers` |
| `GET /api/installers/downloads` | List installer download jobs |
| `GET /api/installers/downloads/:id` | Get status/progress for a specific download job |
| `POST /api/installers/downloads/:id/cancel` | Cancel an active installer download |
| `GET /api/builds` | List persisted build jobs |
| `POST /api/builds` | Start a Dry-Run or Full Offline Compile job |
| `GET /api/builds/:id` | Get build job details and outputs |
| `GET /api/builds/:id/stream` | Stream live build logs over SSE |
| `POST /api/builds/:id/cancel` | Cancel an active build job |
| `GET /api/builds/:id/download/:filename` | Download a generated `.iso`, `.img`, or `SHA256SUMS` file |
| `GET /api/artifacts` | List all compiled media artifacts across build jobs |

---

## Local Development (Without Docker)

```bash
npm install
npm run dev      # Starts Express + Vite middleware on http://localhost:3000
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Builds frontend bundle into dist/
```

To run the unit tests (including `bash -n` / `sh -n` validation of generated scripts):

```bash
npx tsx --test src/utils/generator.test.ts
```

---

## Syncing & Troubleshooting

### Updating After Local Builds (`output-media/.jobs.json` Conflict)

If `git pull origin main` aborts because your running container modified `output-media/.jobs.json`, discard local changes to that runtime file, pull, and force-recreate the container:

```bash
git checkout -- output-media/.jobs.json && git pull origin main && docker compose up -d --build --force-recreate
```

`.gitignore` ignores `output-media/*`, `repo-cache/*`, `input-isos/*`, and `dist-server/`. If `output-media/.jobs.json` is still tracked in your Git history, run `git rm --cached output-media/.jobs.json` once and commit.

### FreeBSD UFS2 Memstick Extraction & Packaging Caveats

- **Extracting `.img` installers on Linux**: Debian's `p7zip-full` cannot reliably unpack FreeBSD UFS2 partitions inside `.img` memstick images. This builder uses **Sleuth Kit** (`mmls` + `tsk_recover`) together with `sgdisk -p`, nested BSD disklabel inspection (`mmls -t bsd -o <slice>`), and direct UFS2/UFS1 superblock magic scanning (`0x19540119` / `0x00011954`) to locate the true partition offset before extracting and capturing any EFI system partition into `boot/efiboot.img`.
  - If a container still logs `Inspecting GPT/MBR partition layout of memstick image with mmls...`, it is running an older image—pull the latest commits and run `docker compose build --no-cache && docker compose up -d --force-recreate`.
- **Authoring memstick `.img` files (Linux vs. FreeBSD)**: Inside Linux Docker, `xorriso` builds hybrid BIOS+UEFI ISOs (or UEFI-only / BIOS-only if the source image contains only one bootloader) and writes fallback memstick `.img` images stamped with `boot/pmbr` when present. If native FreeBSD UFS2/GPT memstick packaging (`makefs` + `mkimg`) is required—particularly for **26.10-BETA pkgbase** targets—run the exported `build-offline-pfsense.sh` script on a FreeBSD host or inside a FreeBSD QEMU helper VM.
- **Installer auto-download failures**: Direct downloads from `atxfiles.netgate.com` may fail due to upstream access restrictions (`403`/`404` or HTML checkout pages), DNS/TLS errors, or outbound proxies. The UI reports the underlying network cause directly; if blocked, download the installer manually from `https://shop.netgate.com/products/netgate-installer` into `./input-isos` and use **Local ISO / IMG**.
- **Reusing cached packages**: Rebuilding the Docker image (`docker compose up -d --build`) preserves `./repo-cache` and `./output-media` on the host, so previously downloaded packages are reused without re-fetching.

## UI Example Screenshots

The **Guide** tab displays the static screenshots stored in `public/assets/examples/` (missing files gracefully display placeholders so builds never fail):

- `public/assets/examples/docker-tab.png` — Main Builder, Live Build Log & Container Toolchain
- `public/assets/examples/presets-section.png` — Build Presets & Reference Templates
- `public/assets/examples/guide-tab.png` — Setup, Verification & Deployment Guide
