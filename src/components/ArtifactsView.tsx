import { useCallback, useEffect, useState } from 'react';
import { Container, Download, FileCode2, HardDrive, RefreshCw } from 'lucide-react';
import type { ArtifactId, CompiledMediaArtifact, GeneratedArtifact } from '../types/builder';
import { downloadTextFile } from '../utils/download';
import { ArtifactViewer } from './ArtifactViewer';

interface ArtifactsViewProps {
  artifacts: GeneratedArtifact[];
  activeId: ArtifactId;
  onSelectId: (id: ArtifactId) => void;
  onDownloadBundle: () => void;
  onOpenDocker: () => void;
  errorCount: number;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function ArtifactsView({
  artifacts,
  activeId,
  onSelectId,
  onDownloadBundle,
  onOpenDocker,
  errorCount,
}: ArtifactsViewProps) {
  const [mediaFiles, setMediaFiles] = useState<CompiledMediaArtifact[]>([]);
  const [outputDir, setOutputDir] = useState<string>('./output-media');
  const [loading, setLoading] = useState<boolean>(true);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/artifacts');
      if (!res.ok) return;
      const data = (await res.json()) as {
        outputDir: string;
        artifacts: CompiledMediaArtifact[];
      };
      setOutputDir(data.outputDir || './output-media');
      setMediaFiles(Array.isArray(data.artifacts) ? data.artifacts : []);
    } catch {
      // Ignore fetch errors in static preview
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  return (
    <div className="space-y-8">
      {/* Section 1: Compiled Offline Media (.iso, .img, SHA256SUMS) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Compiled Offline Media
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Download completed <code className="font-mono text-xs text-slate-800">.iso</code>,{' '}
              <code className="font-mono text-xs text-slate-800">.img</code>, and{' '}
              <code className="font-mono text-xs text-slate-800">SHA256SUMS</code> files directly
              from <code className="font-mono text-xs text-slate-800">{outputDir}</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadMedia()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onOpenDocker}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap hover:bg-sky-800"
            >
              <Container className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Build in Docker</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          {mediaFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <HardDrive className="h-7 w-7 text-slate-300" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800">
                {loading ? 'Scanning output directory…' : 'No compiled media files found yet'}
              </p>
              <p className="max-w-md text-xs text-slate-500">
                Run a Full Offline Compile on the Docker tab to generate bootable .iso, .img, and SHA256SUMS artifacts inside your mounted <code className="font-mono text-slate-700">./output-media</code> folder.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="px-4 py-3">Artifact</th>
                  <th className="px-4 py-3">Release / Profile</th>
                  <th className="px-4 py-3">Build ID</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mediaFiles.map((file) => (
                  <tr key={`${file.jobId}-${file.filename}`} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">
                      {file.filename}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {file.version ? (
                        <>
                          <span className="font-medium text-slate-800">{file.version}</span>
                          {file.consoleMode && (
                            <>
                              <span aria-hidden="true" className="mx-1.5 text-slate-400">·</span>
                              <span className="uppercase">{file.consoleMode}</span>
                            </>
                          )}
                        </>
                      ) : (
                        'Compiled media'
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">
                      {file.jobId.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={file.downloadUrl}
                        className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-800 whitespace-nowrap"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Section 2: Optional Generated Script & Config Files */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Optional Build Script &amp; Config Templates
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Inspect the files generated internally by Docker, or optionally export them for manual offline runs.
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadBundle}
            disabled={errorCount > 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Script Bundle</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-4 py-3">File</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 text-right">Lines</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {artifacts.map((artifact) => {
                const isSelected = artifact.id === activeId;
                const lineCount = artifact.content.split('\n').length;
                const byteSize = new Blob([artifact.content]).size;
                return (
                  <tr
                    key={artifact.id}
                    className={isSelected ? 'bg-sky-50/60' : 'hover:bg-slate-50'}
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectId(artifact.id)}
                        className="inline-flex items-center gap-2 font-mono text-xs font-medium text-sky-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span>{artifact.filename}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <span className="font-medium text-slate-800">{artifact.title}</span>
                      <span aria-hidden="true" className="mx-1.5 text-slate-400">·</span>
                      <span>{artifact.executable ? 'Executable' : 'Config / Docs'}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {lineCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {(byteSize / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => downloadTextFile(artifact.filename, artifact.content)}
                        aria-label={`Download ${artifact.filename}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>Save</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <ArtifactViewer artifacts={artifacts} activeId={activeId} onSelectId={onSelectId} />
      </section>
    </div>
  );
}
