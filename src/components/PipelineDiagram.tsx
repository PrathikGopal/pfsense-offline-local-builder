import { COM_PORT_LABELS, RELEASE_SPECS } from '../data/catalog';
import type { BuildConfig, SizeBreakdown } from '../types/builder';
import { formatMb } from '../utils/validation';

interface PipelineDiagramProps {
  config: BuildConfig;
  size: SizeBreakdown;
}

export function PipelineDiagram({ config, size }: PipelineDiagramProps) {
  const spec = RELEASE_SPECS[config.version];
  const comInfo = COM_PORT_LABELS[config.comPort];

  const consoleDetail =
    config.consoleMode === 'vga'
      ? 'vidconsole, efi'
      : config.consoleMode === 'serial'
      ? `${comInfo.uart} @ ${config.baudRate}`
      : `dual · ${config.primaryConsole} first`;

  const outputDetail =
    config.mediaFormat === 'iso'
      ? 'Hybrid BIOS + UEFI ISO'
      : config.mediaFormat === 'memstick'
      ? config.hostOs === 'freebsd'
        ? 'GPT UFS Memstick (.img)'
        : 'Hybrid USB Memstick (.img)'
      : 'ISO + USB Memstick (.img)';

  const strategyLabel =
    config.patchStrategy === 'file-repo' ? 'file:///offline-repo' : '127.0.0.1:18080 HTTP';

  const stages = [
    {
      index: '01',
      title: 'Netgate Installer',
      line1: config.installerVersion === 'custom' ? 'Custom ISO image' : config.installerVersion,
      line2: config.installerSha256.trim() ? 'SHA256 pinned' : 'Unpinned checksum',
      accent: false,
    },
    {
      index: '02',
      title: 'Offline Repo Mirror',
      line1: `${spec.id} core + main`,
      line2: config.fullRepoMirror ? 'Full repo mirror' : 'Base closure only',
      accent: false,
    },
    {
      index: '03',
      title: 'Console & Hook',
      line1: consoleDetail,
      line2: strategyLabel,
      accent: false,
    },
    {
      index: '04',
      title: 'Output Media',
      line1: outputDetail,
      line2: `Est. ${formatMb(size.totalEstimatedMb)} · ${config.hostOs === 'freebsd' ? 'FreeBSD' : 'Linux'} host`,
      accent: true,
    },
  ];

  return (
    <div
      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      aria-label="Offline installer build pipeline diagram"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-sm font-semibold text-slate-900">
          Build Pipeline Overview
        </h2>
        <p className="text-xs text-slate-500">
          <span>{spec.freebsdBase}</span>
          <span aria-hidden="true" className="mx-1.5">·</span>
          <span>{config.signatureMode === 'netgate-pubkey' ? 'Netgate pubkey' : 'Local fingerprint'}</span>
          {config.embedConfigXml && (
            <>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>config.xml embedded</span>
            </>
          )}
        </p>
      </div>

      {/* Responsive SVG connector diagram on desktop + clean stacked grid on narrow screens */}
      <div className="hidden lg:block">
        <svg
          viewBox="0 0 920 112"
          className="h-auto w-full"
          role="img"
          aria-label={`Pipeline from Netgate Installer ${config.installerVersion} through offline mirror and ${config.consoleMode} console hook to ${outputDetail}`}
        >
          <defs>
            <marker
              id="pipeline-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#64748b" />
            </marker>
          </defs>

          {stages.map((stage, idx) => {
            const x = idx * 234;
            const boxWidth = 204;
            return (
              <g key={stage.index}>
                <rect
                  x={x + 1}
                  y={8}
                  width={boxWidth}
                  height={94}
                  rx={8}
                  fill={stage.accent ? '#f0f9ff' : '#f8fafc'}
                  stroke={stage.accent ? '#0369a1' : '#e2e8f0'}
                  strokeWidth={stage.accent ? 1.5 : 1}
                />
                <text
                  x={x + 16}
                  y={32}
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="11"
                  fontWeight="500"
                  fill={stage.accent ? '#0369a1' : '#64748b'}
                >
                  {stage.index}
                </text>
                <text
                  x={x + 38}
                  y={32}
                  fontFamily="Bricolage Grotesque, sans-serif"
                  fontSize="13.5"
                  fontWeight="700"
                  fill="#0f172a"
                >
                  {stage.title}
                </text>
                <text
                  x={x + 16}
                  y={60}
                  fontFamily="DM Sans, sans-serif"
                  fontSize="12"
                  fontWeight="500"
                  fill="#334155"
                >
                  {stage.line1}
                </text>
                <text
                  x={x + 16}
                  y={80}
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="10.5"
                  fill={stage.accent ? '#075985' : '#64748b'}
                >
                  {stage.line2}
                </text>
                {idx < stages.length - 1 && (
                  <line
                    x1={x + boxWidth + 4}
                    y1={55}
                    x2={x + 230}
                    y2={55}
                    stroke="#64748b"
                    strokeWidth="1.25"
                    markerEnd="url(#pipeline-arrow)"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact mobile/tablet pipeline representation */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:hidden">
        {stages.map((stage) => (
          <div
            key={stage.index}
            className={`rounded-lg border px-3.5 py-2.5 ${
              stage.accent
                ? 'border-sky-700 bg-sky-50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex items-baseline gap-2">
              <span
                className={`font-mono text-xs tabular-nums ${
                  stage.accent ? 'text-sky-700' : 'text-slate-500'
                }`}
              >
                {stage.index}
              </span>
              <span className="font-display text-sm font-semibold text-slate-900">
                {stage.title}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-slate-700">{stage.line1}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">{stage.line2}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
