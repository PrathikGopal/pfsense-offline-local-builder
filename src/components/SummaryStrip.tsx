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
    { label: 'Netgate Installer', mb: size.installerMb, color: 'bg-[#1e5585]' },
    { label: 'Core Repo', mb: size.coreRepoMb, color: 'bg-[#267ec2]' },
    { label: 'Main Base', mb: size.mainBaseMb, color: 'bg-[#62beef]' },
    { label: 'FS Overhead', mb: size.filesystemOverheadMb, color: 'bg-[#33516e]' },
  ].filter((s) => s.mb > 0);

  return (
    <section
      aria-label="Estimated media size and preflight validation"
      className="rounded-xl border border-pf-border bg-pf-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-pf-muted">Estimated Offline Media Size</p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
            <span className="font-display text-2xl font-bold tracking-tight text-white tabular-nums">
              {formatMb(size.totalEstimatedMb)}
            </span>
            <span className="text-xs text-[#b7cde2]">
              <span>{size.fitsUsb4000Mb ? 'Fits 4 GB USB' : size.fitsUsb8000Mb ? 'Needs 8 GB USB' : 'Needs 16 GB+ USB'}</span>
              <span aria-hidden="true" className="mx-1.5 text-pf-border">·</span>
              <span>{size.fitsDvd4700Mb ? 'Fits 4.7 GB DVD' : 'Exceeds DVD'}</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton ${
            errors.length > 0
              ? 'border-rose-700/70 bg-rose-950/60 text-rose-200 hover:bg-rose-900/60'
              : warnings.length > 0
              ? 'border-amber-700/70 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60'
              : 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/50'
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
      <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-pf-recessed ring-1 ring-pf-border/50" aria-hidden="true">
        {segments.map((seg) => (
          <div
            key={seg.label}
            className={`${seg.color} transition-[width] duration-200`}
            style={{ width: `${Math.max((seg.mb / total) * 100, 1)}%` }}
            title={`${seg.label}: ${formatMb(seg.mb)}`}
          />
        ))}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#c7dcef]">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-xs ${seg.color}`} aria-hidden="true" />
            <span>{seg.label}</span>
            <span className="font-mono text-[11px] text-pf-muted tabular-nums">{formatMb(seg.mb)}</span>
          </span>
        ))}
      </div>

      {/* Expandable preflight notices (also auto-shown if there is an error) */}
      {(expanded || errors.length > 0) && issues.length > 0 && (
        <div className="mt-4 border-t border-pf-border/60 pt-3 space-y-2">
          {issues.map((issue) => (
            <div
              key={issue.id}
              role={issue.severity === 'error' ? 'alert' : 'note'}
              className="flex items-start gap-2.5 text-xs"
            >
              {issue.severity === 'error' ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
              ) : issue.severity === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pf-picton" aria-hidden="true" />
              )}
              <div>
                <p
                  className={
                    issue.severity === 'error'
                      ? 'font-medium text-rose-200'
                      : issue.severity === 'warning'
                      ? 'font-medium text-amber-200'
                      : 'font-medium text-slate-100'
                  }
                >
                  <span className="capitalize">{issue.severity}:</span> {issue.message}
                </p>
                {issue.remediation && (
                  <p className="mt-0.5 text-pf-muted">{issue.remediation}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
