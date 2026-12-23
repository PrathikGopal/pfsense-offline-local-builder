import { useState } from 'react';
import { Check, Copy, Download, Terminal } from 'lucide-react';
import type { ArtifactId, GeneratedArtifact } from '../types/builder';
import { copyToClipboard, downloadTextFile } from '../utils/download';

interface ArtifactViewerProps {
  artifacts: GeneratedArtifact[];
  activeId: ArtifactId;
  onSelectId: (id: ArtifactId) => void;
  cliPreview?: string;
}

export function ArtifactViewer({
  artifacts,
  activeId,
  onSelectId,
  cliPreview,
}: ArtifactViewerProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const active = artifacts.find((a) => a.id === activeId) ?? artifacts[0];
  const lines = active.content.split('\n');

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  return (
    <section
      aria-label="Generated build artifacts"
      className="overflow-hidden rounded-xl border border-pf-border bg-[#060d17]"
    >
      {/* Full-width file tab strip so all 6 filenames remain visible on desktop */}
      <div className="border-b border-pf-border/70 bg-[#04080e] px-2 pt-2">
        <div
          role="tablist"
          aria-label="Generated files"
          className="flex items-center gap-0.5 overflow-x-auto pb-0"
        >
          {artifacts.map((artifact) => {
            const isActive = artifact.id === active.id;
            return (
              <button
                key={artifact.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectId(artifact.id)}
                className={`border-b-2 px-2.5 py-2 font-mono text-[11.5px] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pf-picton ${
                  isActive
                    ? 'border-pf-picton bg-[#0b1829] text-white'
                    : 'border-transparent text-pf-muted hover:bg-pf-surface hover:text-white'
                }`}
              >
                {artifact.filename}
              </button>
            );
          })}
        </div>
      </div>

      {/* File descriptor row with Copy / Save actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-pf-border/70 bg-[#07121f] px-4 py-2.5 text-xs text-pf-muted">
        <p className="min-w-0">
          <span className="font-medium text-white">{active.title}</span>
          <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
          <span>{active.description}</span>
          <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
          <span className="font-mono tabular-nums">{lines.length} lines</span>
          {active.executable && (
            <>
              <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
              <span className="font-mono text-pf-picton">chmod +x</span>
            </>
          )}
        </p>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleCopy(active.id, active.content)}
            aria-label={`Copy ${active.filename} to clipboard`}
            className="inline-flex items-center gap-1.5 rounded-md border border-pf-border bg-pf-recessed px-2.5 py-1 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors hover:border-pf-picton/60 hover:bg-pf-elephant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
          >
            {copiedKey === active.id ? (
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
          <button
            type="button"
            onClick={() => downloadTextFile(active.filename, active.content)}
            aria-label={`Download ${active.filename}`}
            className="inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-[#1e5585] to-[#267ec2] px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap shrink-0 ring-1 ring-pf-picton/40 transition-colors hover:from-[#2669a3] hover:to-[#3393db] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
          >
            <Download className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
            <span>Save File</span>
          </button>
        </div>
      </div>

      {/* Scrollable code viewport */}
      <div className="code-scroll max-h-[540px] overflow-auto bg-[#04080e] p-4">
        <pre className="font-mono text-[12.5px] leading-relaxed text-[#dce9f6]">
          <code>
            {lines.map((line, index) => (
              <div key={index} className="table-row">
                <span
                  aria-hidden="true"
                  className="table-cell select-none pr-4 text-right text-[#466382] tabular-nums"
                >
                  {index + 1}
                </span>
                <span className="table-cell whitespace-pre">{line || ' '}</span>
              </div>
            ))}
          </code>
        </pre>
      </div>

      {/* Optional live CLI invocation bar */}
      {cliPreview && (
        <div className="flex items-center justify-between gap-3 border-t border-pf-border/70 bg-[#07121f] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-pf-picton" aria-hidden="true" />
            <code className="truncate font-mono text-xs text-white">{cliPreview}</code>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('cli-preview', cliPreview)}
            aria-label="Copy CLI command"
            className="inline-flex items-center gap-1.5 rounded border border-pf-border bg-pf-recessed px-2.5 py-1 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 hover:border-pf-picton/60 hover:bg-pf-elephant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
          >
            {copiedKey === 'cli-preview' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
                <span>Copy CLI</span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
