import { Container } from 'lucide-react';

export type WorkspaceTab = 'docker' | 'builder' | 'artifacts' | 'presets' | 'guide';

interface HeaderProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onPrimaryAction: () => void;
  primaryLabel: string;
  primaryShortLabel: string;
  primaryTitle: string;
  errorCount: number;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'docker', label: 'Docker' },
  { id: 'builder', label: 'Builder' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'presets', label: 'Presets' },
  { id: 'guide', label: 'Guide' },
];

export function Header({
  activeTab,
  onSelectTab,
  onPrimaryAction,
  primaryLabel,
  primaryShortLabel,
  primaryTitle,
  errorCount,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:gap-6 sm:px-6 md:gap-8 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#docker"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('docker');
          }}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
        >
          pfSense Offline Builder
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-700 ${
                  isActive
                    ? 'text-sky-800'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-sky-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <button
          type="button"
          onClick={onPrimaryAction}
          disabled={errorCount > 0}
          aria-label={primaryLabel}
          title={errorCount > 0 ? 'Resolve configuration errors before building' : primaryTitle}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors sm:gap-2 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
            errorCount > 0
              ? 'cursor-not-allowed bg-slate-200 text-slate-500'
              : 'bg-sky-700 text-white hover:bg-sky-800'
          }`}
        >
          <Container className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">{primaryShortLabel}</span>
          <span className="hidden sm:inline">{primaryLabel}</span>
        </button>
      </div>

      {/* Mobile navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 px-4 py-1.5 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-sky-50 text-sky-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
