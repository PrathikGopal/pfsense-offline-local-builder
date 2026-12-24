import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { COM_PORT_LABELS } from '../data/catalog';
import type { BuildConfig } from '../types/builder';
import { copyToClipboard } from '../utils/download';
import { getConsoleSummary } from '../utils/generator';

interface GuideViewProps {
  config: BuildConfig;
}

interface CommandCard {
  id: string;
  title: string;
  description: string;
  command: string;
}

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
  p7zip-full gdisk dosfstools mtools \\
  rsync jq dnsutils zstd xz-utils bsdmainutils`;

  const commands: CommandCard[] = [
    {
      id: 'docker-run',
      title: '01. Start the Fully offline install Builder',
      description: 'Pre-installs xorriso, squashfs-tools, gdisk, mtools, zstd, rsync, and Python 3 inside the container with persistent volumes.',
      command: `mkdir -p input-isos repo-cache output-media
# Optional: place netgate-installer-v1.2-RELEASE-amd64.iso or
# netgate-installer-26.10-BETA-amd64.iso inside ./input-isos
docker compose up -d --build`,
    },
    {
      id: 'docker-logs',
      title: '02. Monitor Logs & Verify ./output-media Artifacts',
      description: 'Follow container logs while compiling, then verify SHA256SUMS for generated .iso and .img files before flashing.',
      command: `# Watch live container & build logs
docker compose logs -f pfsense-offline-builder

# Verify generated images & checksums
ls -lh output-media/pfSense-*/
(cd output-media/pfSense-* && sha256sum -c SHA256SUMS)`,
    },
    {
      id: 'qemu-bios',
      title: '03. Verify Offline Boot (QEMU · Legacy BIOS · No NIC)',
      description: 'Attaches zero network interfaces (-nic none) to prove the installer requires no WAN access during setup.',
      command: `qemu-system-x86_64 \\
  -m 2048 -smp 2 \\
  -nic none \\
  -cdrom ${config.outputDir}/${isoName} \\
  -boot d ${qemuConsole}`,
    },
    {
      id: 'qemu-uefi',
      title: '04. Verify Offline Boot (QEMU · UEFI OVMF · No NIC)',
      description: 'Validates the UEFI El Torito boot image and GOP / serial redirection behavior prior to writing hardware media.',
      command: `qemu-system-x86_64 \\
  -m 2048 -smp 2 \\
  -nic none \\
  -bios /usr/share/OVMF/OVMF_CODE.fd \\
  -cdrom ${config.outputDir}/${isoName} \\
  -boot d ${qemuConsole}`,
    },
    {
      id: 'flash',
      title: '05. Flash USB Memstick Image',
      description: 'Verify your target device path carefully with lsblk / diskutil / geom disk list before writing raw blocks.',
      command: `# Linux
sudo dd if=${config.outputDir}/${imgName} of=/dev/sdX bs=4M status=progress conv=fsync && sudo sync

# FreeBSD
sudo dd if=${config.outputDir}/${imgName} of=/dev/daX bs=4M conv=sync status=progress`,
    },
    {
      id: 'serial-override',
      title: '06. Optional Host Dependencies / Boot Override',
      description: 'Manual fallback packages if running build-offline-pfsense.sh directly outside Docker, plus loader console override.',
      command: `# Manual host deps (${config.hostOs === 'freebsd' ? 'FreeBSD' : 'Debian/Ubuntu'})
${hostInstallCmd}

# Loader countdown override (press 3 or 7)
set boot_multicons="YES"
set boot_serial="YES"
set comconsole_speed="${config.baudRate}"
set console="comconsole,vidconsole"`,
    },
  ];

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-pf-blumine/70 bg-gradient-to-r from-[#0e273b] via-[#133d61] to-[#081320] p-5 sm:p-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Verification &amp; Deployment Guide
        </h1>
        <p className="mt-1 text-sm text-[#c7dcef]">
          Local Docker workflow and QEMU verification commands pre-filled for{' '}
          <strong className="font-semibold text-pf-picton">{config.version}</strong>,{' '}
          <strong className="font-semibold text-pf-picton">{config.mediaFormat.toUpperCase()}</strong> media, and{' '}
          <strong className="font-semibold text-pf-picton">{config.consoleMode.toUpperCase()}</strong> console.
        </p>
      </div>

      {/* FreeBSD pkgbase memstick note */}
      <div className="rounded-xl border border-amber-600/60 bg-[#2a1e05]/85 px-4 py-3 text-xs text-amber-100">
        <strong className="font-semibold text-amber-300">Note on FreeBSD UFS/GPT memstick images (26.10-BETA pkgbase):</strong>{' '}
        Linux Docker builds hybrid bootable ISOs and fallback memstick images with{' '}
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

      {/* Step-by-step command blocks */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {commands.map((item) => (
          <section
            key={item.id}
            className="flex flex-col overflow-hidden rounded-xl border border-pf-border bg-pf-surface"
          >
            <div className="flex items-start justify-between gap-3 border-b border-pf-border/70 bg-[#07121f] px-5 py-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">{item.title}</h2>
                <p className="mt-1 text-xs text-pf-muted">{item.description}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(item.id, item.command)}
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
        ))}
      </div>
    </div>
  );
}
