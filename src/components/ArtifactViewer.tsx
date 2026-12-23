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
      className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900"
    >
      {/* Full-width file tab strip so all 6 filenames remain visible on desktop */}
      <div className="border-b border-slate-800 bg-slate-950 px-2 pt-2">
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
                className={`border-b-2 px-2.5 py-2 font-mono text-[11.5px] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-400 ${
                  isActive
                    ? 'border-sky-400 bg-slate-900 text-white'
                    : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
                }`}
              >
                {artifact.filename}
              </button>
            );
          })}
        </div>
      </div>

      {/* File descriptor row with Copy / Save actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2.5 text-xs text-slate-400">
        <p className="min-w-0">
          <span className="font-medium text-slate-200">{active.title}</span>
          <span aria-hidden="true" className="mx-1.5">·</span>
          <span>{active.description}</span>
          <span aria-hidden="true" className="mx-1.5">·</span>
          <span className="font-mono tabular-nums">{lines.length} lines</span>
          {active.executable && (
            <>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="font-mono text-sky-300">chmod +x</span>
            </>
          )}
        </p>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleCopy(active.id, active.content)}
            aria-label={`Copy ${active.filename} to clipboard`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-slate-600 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            {copiedKey === active.id ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(active.filename, active.content)}
            aria-label={`Download ${active.filename}`}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save File</span>
          </button>
        </div>
      </div>

      {/* Scrollable code viewport */}
      <div className="code-scroll max-h-[540px] overflow-auto bg-slate-900 p-4">
        <pre className="font-mono text-[12.5px] leading-relaxed text-slate-100">
          <code>
            {lines.map((line, index) => (
              <div key={index} className="table-row">
                <span
                  aria-hidden="true"
                  className="table-cell select-none pr-4 text-right text-slate-600 tabular-nums"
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
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-slate-950 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
            <code className="truncate font-mono text-xs text-slate-200">{cliPreview}</code>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('cli-preview', cliPreview)}
            aria-label="Copy CLI command"
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            {copiedKey === 'cli-preview' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy CLI</span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
