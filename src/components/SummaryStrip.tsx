import { useState } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { SizeBreakdown, ValidationIssue } from '../types/builder';
import { formatMb } from '../utils/validation';

interface SummaryStripProps {
  size: SizeBreakdown;
  issues: ValidationIssue[];
}

export function SummaryStrip({ size, issues }: SummaryStripProps) {
  const [expanded, setExpanded] = useState(false);

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');

  const total = Math.max(size.totalEstimatedMb, 1);
  const segments = [
    { label: 'Netgate Installer', mb: size.installerMb, color: 'bg-slate-700' },
    { label: 'Core Repo', mb: size.coreRepoMb, color: 'bg-sky-700' },
    { label: 'Main Base', mb: size.mainBaseMb, color: 'bg-sky-500' },
    { label: 'FS Overhead', mb: size.filesystemOverheadMb, color: 'bg-slate-300' },
  ].filter((s) => s.mb > 0);

  return (
    <section
      aria-label="Estimated media size and preflight validation"
      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Estimated Offline Media Size</p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
            <span className="font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              {formatMb(size.totalEstimatedMb)}
            </span>
            <span className="text-xs text-slate-500">
              <span>{size.fitsUsb4000Mb ? 'Fits 4 GB USB' : size.fitsUsb8000Mb ? 'Needs 8 GB USB' : 'Needs 16 GB+ USB'}</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span>{size.fitsDvd4700Mb ? 'Fits 4.7 GB DVD' : 'Exceeds DVD'}</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
            errors.length > 0
              ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
              : warnings.length > 0
              ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          {errors.length > 0 ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : warnings.length > 0 ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="tabular-nums">
            {errors.length > 0
              ? `${errors.length} error${errors.length === 1 ? '' : 's'}${warnings.length > 0 ? ` · ${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : ''}`
              : warnings.length > 0
              ? `${warnings.length} warning${warnings.length === 1 ? '' : 's'}${infos.length > 0 ? ` · ${infos.length} note${infos.length === 1 ? '' : 's'}` : ''}`
              : `Ready · ${infos.length} note${infos.length === 1 ? '' : 's'}`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Stacked size distribution bar */}
      <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        {segments.map((seg) => (
          <div
            key={seg.label}
            className={`${seg.color} transition-[width] duration-200`}
            style={{ width: `${Math.max((seg.mb / total) * 100, 1)}%` }}
            title={`${seg.label}: ${formatMb(seg.mb)}`}
          />
        ))}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-xs ${seg.color}`} aria-hidden="true" />
            <span>{seg.label}</span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">{formatMb(seg.mb)}</span>
          </span>
        ))}
      </div>

      {/* Expandable preflight notices (also auto-shown if there is an error) */}
      {(expanded || errors.length > 0) && issues.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3 space-y-2">
          {issues.map((issue) => (
            <div
              key={issue.id}
              role={issue.severity === 'error' ? 'alert' : 'note'}
              className="flex items-start gap-2.5 text-xs"
            >
              {issue.severity === 'error' ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" aria-hidden="true" />
              ) : issue.severity === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
              )}
              <div>
                <p
                  className={
                    issue.severity === 'error'
                      ? 'font-medium text-red-800'
                      : issue.severity === 'warning'
                      ? 'font-medium text-amber-900'
                      : 'font-medium text-slate-700'
                  }
                >
                  <span className="capitalize">{issue.severity}:</span> {issue.message}
                </p>
                {issue.remediation && (
                  <p className="mt-0.5 text-slate-500">{issue.remediation}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
