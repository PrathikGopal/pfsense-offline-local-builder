import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { COM_PORT_LABELS } from '../data/catalog';
import type { BuildConfig } from '../types/builder';
import { copyToClipboard } from '../utils/download';
import { getConsoleSummary } from '../utils/generator';
import { UiExamplesGallery } from './UiExamplesGallery';

interface GuideViewProps {
  config: BuildConfig;
}

interface CommandCard {
  id: string;
  title: string;
  description: string;
  command: string;
}

interface WalkthroughStep {
  step: string;
  title: string;
  detail: string;
}

const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    step: '01',
    title: 'Select Release, Media Format & Console Persistence',
    detail:
      'Pick pfSense CE 2.9.2-RELEASE or pfSense 26.10-BETA (Unified pkgbase), choose ISO, IMG, or Both, then configure VGA, Serial, or Dual console with baud rate and COM port. Keep "Persist console" enabled to write /boot/loader.conf.local and /etc/ttys onto the target system.',
  },
  {
    step: '02',
    title: 'Supply Base Netgate Installer Media',
    detail:
      'Use Auto-Download URL or manually download the installer from shop.netgate.com/products/netgate-installer (free checkout) and place the .iso, .iso.gz, .img, or .img.gz file in ./input-isos. The UI auto-detects local files every 4 seconds and supports an optional 64-char SHA256 pin.',
  },
  {
    step: '03',
    title: 'Stage Optional config.xml & Choose Run Mode',
    detail:
      'Attach an optional config.xml (max 256 KB, kept in memory for the session and staged per build) for unattended restore. Run Dry-Run (Plan Check) first to validate options without downloading, then start Full Offline Compile to mirror repositories and build media.',
  },
  {
    step: '04',
    title: 'Monitor SSE Logs, Verify SHA256SUMS & Test in QEMU',
    detail:
      'Watch live stdout/stderr streaming in the build log panel. When finished, each build writes .iso, .img, and SHA256SUMS inside a timestamped ./output-media/pfSense-<details>-<timestamp>-<id>/ folder. Verify checksums and test offline boot in QEMU with -nic none (both legacy BIOS and UEFI OVMF).',
  },
  {
    step: '05',
    title: 'Flash the Final .img to USB or Target Disk',
    detail:
      'Identify the exact removable disk with lsblk (Linux), diskutil list (macOS), or geom disk list (FreeBSD) before flashing with dd using conv=fsync (Linux) or conv=sync (FreeBSD). Double-check the target device path so you never overwrite a system drive.',
  },
];

export function GuideView({ config }: GuideViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { consoleTag } = getConsoleSummary(config);
  const comInfo = COM_PORT_LABELS[config.comPort];

  const isoName = `pfSense-${config.version}-offline-${consoleTag}-amd64.iso`;
  const imgName = `pfSense-${config.version}-offline-${consoleTag}-memstick-amd64.img`;
  const qemuConsole =
    config.consoleMode === 'serial'
      ? '-nographic -serial mon:stdio'
      : config.consoleMode === 'both'
      ? '-serial mon:stdio'
      : '-display default';

  const hostInstallCmd =
    config.hostOs === 'freebsd'
      ? 'sudo pkg install -y curl python3 zstd rsync'
      : `sudo apt-get update && sudo apt-get install -y \\
  curl wget python3 xorriso squashfs-tools \\
  p7zip-full sleuthkit gdisk dosfstools mtools \\
  rsync jq dnsutils zstd xz-utils bsdmainutils`;

  const dockerSetupCards: CommandCard[] = [
    {
      id: 'compose-ghcr',
      title: 'Option A · Docker Compose (GHCR Image — Recommended)',
      description:
        'No git clone required. Save this docker-compose.yml alongside input-isos, repo-cache, and output-media, then pull and start.',
      command: `mkdir -p pfsense-offline-builder/{input-isos,repo-cache,output-media}
cd pfsense-offline-builder

cat <<'EOF' > docker-compose.yml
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
EOF

docker compose pull && docker compose up -d
# Open http://localhost:2610`,
    },
    {
      id: 'compose-source',
      title: 'Option B · Build from Source (Docker Compose)',
      description:
        'Clone the repository and compile the container image locally using the included Dockerfile and docker-compose.yml.',
      command: `git clone https://github.com/PrathikGopal/pfsense-offline-local-builder.git
cd pfsense-offline-local-builder
mkdir -p input-isos repo-cache output-media
docker compose up -d --build
docker compose logs -f pfsense-offline-builder`,
    },
    {
      id: 'docker-run-single',
      title: 'Option C · Single docker run Command',
      description:
        'Launch the published container directly with the three persistent host volume mounts on port 2610.',
      command: `mkdir -p input-isos repo-cache output-media
docker run -d --name pfsense-offline-builder -p 2610:2610 \\
  -v ./input-isos:/data/input:ro \\
  -v ./repo-cache:/data/cache \\
  -v ./output-media:/data/output \\
  --restart unless-stopped \\
  ghcr.io/prathikgopal/pfsense-offline-local-builder:latest`,
    },
  ];

  const commands: CommandCard[] = [
    {
      id: 'docker-logs',
      title: '01. Monitor Logs & Verify SHA256SUMS',
      description: 'Follow container output while compiling, then confirm every generated .iso and .img checksum inside its timestamped build folder.',
      command: `# Watch live container & build logs
docker compose logs -f pfsense-offline-builder

# Inspect generated build folders & verify checksums
ls -lh output-media/pfSense-*/
(cd output-media/pfSense-* && sha256sum -c SHA256SUMS)`,
    },
    {
      id: 'qemu-bios',
      title: '02. Test Offline Boot (QEMU · Legacy BIOS · No NIC)',
      description: 'Attaches zero network interfaces (-nic none) to prove the installer runs fully offline.',
      command: `qemu-system-x86_64 \\
  -m 2048 -smp 2 \\
  -nic none \\
  -cdrom output-media/pfSense-*/${isoName} \\
  -boot d ${qemuConsole}`,
    },
    {
      id: 'qemu-uefi',
      title: '03. Test Offline Boot (QEMU · UEFI OVMF · No NIC)',
      description: 'Validates UEFI El Torito boot and GOP / serial redirection behavior before flashing hardware media.',
      command: `qemu-system-x86_64 \\
  -m 2048 -smp 2 \\
  -nic none \\
  -bios /usr/share/OVMF/OVMF_CODE.fd \\
  -cdrom output-media/pfSense-*/${isoName} \\
  -boot d ${qemuConsole}`,
    },
    {
      id: 'flash',
      title: '04. Identify Target Disk & Flash .img',
      description: 'Always confirm the exact target device path before writing raw blocks.',
      command: `# Identify your removable USB / disk first:
lsblk                     # Linux
diskutil list             # macOS
geom disk list            # FreeBSD

# Linux (replace /dev/sdX with your USB device)
sudo dd if=output-media/pfSense-*/${imgName} of=/dev/sdX bs=4M status=progress conv=fsync && sudo sync

# FreeBSD (replace /dev/daX with your USB device)
sudo dd if=output-media/pfSense-*/${imgName} of=/dev/daX bs=4M conv=sync status=progress`,
    },
    {
      id: 'serial-override',
      title: '05. Optional Host Dependencies / Boot Override',
      description: 'Fallback packages for running build-offline-pfsense.sh outside Docker, plus loader prompt console override.',
      command: `# Manual host deps (${config.hostOs === 'freebsd' ? 'FreeBSD' : 'Debian/Ubuntu'})
${hostInstallCmd}

# Loader countdown override (press 3 or 7)
set boot_multicons="YES"
set boot_serial="YES"
set comconsole_speed="${config.baudRate}"
set console="comconsole,vidconsole"`,
    },
    {
      id: 'git-sync',
      title: '06. Pull Updates Cleanly (.jobs.json Conflict)',
      description: 'Discard local changes to runtime job history before pulling updates and recreating the container.',
      command: `git checkout -- output-media/.jobs.json \\
  && git pull origin main \\
  && docker compose up -d --build --force-recreate`,
    },
  ];

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const renderCommandCard = (item: CommandCard, fullWidth = false) => (
    <section
      key={item.id}
      className={`flex flex-col overflow-hidden rounded-xl border border-pf-border bg-pf-surface ${
        fullWidth ? 'lg:col-span-2' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-pf-border/70 bg-[#07121f] px-5 py-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">{item.title}</h3>
          <p className="mt-1 text-xs text-pf-muted">{item.description}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy(item.id, item.command)}
          aria-label={`Copy ${item.title}`}
          className="inline-flex items-center gap-1 rounded-md border border-pf-border bg-pf-recessed px-2.5 py-1 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 hover:border-pf-picton/60 hover:bg-pf-elephant"
        >
          {copiedId === item.id ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="code-scroll flex-1 overflow-x-auto bg-[#04080e] p-4 font-mono text-xs leading-relaxed text-[#dce9f6]">
        <code>{item.command}</code>
      </pre>
    </section>
  );

  return (
    <div className="space-y-8">
      <div className="rounded-xl border border-pf-blumine/70 bg-gradient-to-r from-[#0e273b] via-[#133d61] to-[#081320] p-5 sm:p-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Setup, Verification &amp; Deployment Guide
        </h1>
        <p className="mt-1 text-sm text-[#c7dcef]">
          Docker setup methods, end-to-end UI walkthrough, and QEMU/flashing commands pre-filled for{' '}
          <strong className="font-semibold text-pf-picton">{config.version}</strong>,{' '}
          <strong className="font-semibold text-pf-picton">{config.mediaFormat.toUpperCase()}</strong> media, and{' '}
          <strong className="font-semibold text-pf-picton">{config.consoleMode.toUpperCase()}</strong> console.
        </p>
      </div>

      {/* Docker Setup Methods */}
      <section aria-labelledby="docker-setup-heading" className="space-y-4">
        <div>
          <h2 id="docker-setup-heading" className="font-display text-lg font-bold tracking-tight text-white">
            Docker Setup Methods
          </h2>
          <p className="mt-0.5 text-xs text-pf-muted">
            Choose the pre-built GHCR image for fastest startup, build from source, or run a single container command.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {renderCommandCard(dockerSetupCards[0], true)}
          {renderCommandCard(dockerSetupCards[1])}
          {renderCommandCard(dockerSetupCards[2])}
        </div>
      </section>

      {/* End-to-End UI to Flashing Walkthrough */}
      <section aria-labelledby="walkthrough-heading" className="space-y-4">
        <div>
          <h2 id="walkthrough-heading" className="font-display text-lg font-bold tracking-tight text-white">
            End-to-End Workflow (UI to Flashing)
          </h2>
          <p className="mt-0.5 text-xs text-pf-muted">
            Five steps from choosing build options in the web UI to booting verified offline media on target hardware.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          {WALKTHROUGH_STEPS.map((item) => (
            <article
              key={item.step}
              className="flex flex-col rounded-xl border border-pf-border bg-pf-surface p-4"
            >
              <span className="font-mono text-xs font-semibold text-pf-picton">STEP {item.step}</span>
              <h3 className="mt-1.5 font-display text-sm font-semibold text-white leading-snug">
                {item.title}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-pf-muted">{item.detail}</p>
            </article>
          ))}
        </div>
      </section>

      {/* FreeBSD pkgbase memstick note */}
      <div className="rounded-xl border border-amber-600/60 bg-[#2a1e05]/85 px-4 py-3 text-xs text-amber-100">
        <strong className="font-semibold text-amber-300">Note on FreeBSD UFS/GPT memstick images (26.10-BETA pkgbase):</strong>{' '}
        Linux Docker extracts UFS1/UFS2 <code className="font-mono text-amber-200">.img</code> installers using Sleuth Kit (<code className="font-mono text-amber-200">mmls</code>/<code className="font-mono text-amber-200">tsk_recover</code>) and builds hybrid bootable ISOs and fallback memstick images with{' '}
        <code className="font-mono text-amber-200">xorriso</code>/<code className="font-mono text-amber-200">gdisk</code>/<code className="font-mono text-amber-200">mtools</code>.
        If native FreeBSD UFS/GPT memstick packaging (<code className="font-mono text-amber-200">makefs</code>/<code className="font-mono text-amber-200">mkimg</code>) is required for{' '}
        <code className="font-mono text-amber-200">26.10-BETA</code> <code className="font-mono text-amber-200">pkgbase</code>, run the final memstick packaging step on a FreeBSD host or via a QEMU FreeBSD helper.
      </div>

      {/* Console matrix summary */}
      <div className="overflow-x-auto rounded-xl border border-pf-border bg-pf-surface">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-pf-border bg-[#07121f] text-xs font-medium text-[#b7cde2]">
              <th className="px-4 py-3">Mode</th>
              <th className="px-4 py-3">loader.conf console</th>
              <th className="px-4 py-3">boot.config</th>
              <th className="px-4 py-3">Use Case</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-pf-border/40 text-xs">
            <tr className={config.consoleMode === 'vga' ? 'bg-pf-blumine/35' : ''}>
              <td className="px-4 py-3 font-medium text-white">VGA</td>
              <td className="px-4 py-3 font-mono text-pf-picton">vidconsole,efi</td>
              <td className="px-4 py-3 font-mono text-[#d4e5f5]">-V</td>
              <td className="px-4 py-3 text-pf-muted">Hypervisors (Proxmox, ESXi), desktops, IPMI KVM</td>
            </tr>
            <tr className={config.consoleMode === 'serial' ? 'bg-pf-blumine/35' : ''}>
              <td className="px-4 py-3 font-medium text-white">Serial</td>
              <td className="px-4 py-3 font-mono text-pf-picton">comconsole</td>
              <td className="px-4 py-3 font-mono text-[#d4e5f5]">-Dh -S{config.baudRate}</td>
              <td className="px-4 py-3 text-pf-muted">Headless rack appliances over {comInfo.label}</td>
            </tr>
            <tr className={config.consoleMode === 'both' ? 'bg-pf-blumine/35' : ''}>
              <td className="px-4 py-3 font-medium text-white">Both (Dual)</td>
              <td className="px-4 py-3 font-mono text-pf-picton">
                {config.primaryConsole === 'serial' ? 'comconsole,vidconsole' : 'vidconsole,comconsole'}
              </td>
              <td className="px-4 py-3 font-mono text-[#d4e5f5]">-D -S{config.baudRate}</td>
              <td className="px-4 py-3 text-pf-muted">Universal field media supporting monitor and serial simultaneously</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Step-by-step verification & flashing commands */}
      <section aria-labelledby="commands-heading" className="space-y-4">
        <h2 id="commands-heading" className="font-display text-lg font-bold tracking-tight text-white">
          Verification, QEMU &amp; Flashing Commands
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {commands.map((item) => renderCommandCard(item))}
        </div>
      </section>

      {/* UI Examples screenshot gallery */}
      <UiExamplesGallery />
    </div>
  );
}
