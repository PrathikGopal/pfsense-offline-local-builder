import { Github } from 'lucide-react';

export type WorkspaceTab = 'docker' | 'presets' | 'guide';

const GITHUB_REPO_URL = 'https://github.com/PrathikGopal/pfsense-offline-local-builder';

interface HeaderProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'docker', label: 'Docker' },
  { id: 'presets', label: 'Presets' },
  { id: 'guide', label: 'Guide' },
];

export function Header({ activeTab, onSelectTab }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-pf-blumine/55 bg-[#04080e]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:gap-6 sm:px-6 md:gap-8 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#docker"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('docker');
          }}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
        >
          <span>pf</span>
          <span className="text-pf-picton">Sense</span>
          <span> Offline Builder</span>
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
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pf-picton ${
                  isActive
                    ? 'text-pf-picton'
                    : 'text-[#b7cde2] hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-pf-picton shadow-[0_0_8px_rgba(98,190,239,0.65)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: GitHub repository link */}
        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open GitHub repository"
          title="Open GitHub repository"
          className="inline-flex items-center gap-1.5 rounded-lg border border-pf-border bg-[#07111d] px-3 py-2 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors hover:border-pf-picton/60 hover:bg-pf-elephant sm:gap-2 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
        >
          <Github className="h-4 w-4 shrink-0 text-pf-picton" aria-hidden="true" />
          <span>GitHub</span>
        </a>
      </div>

      {/* Mobile navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="flex items-center gap-1 overflow-x-auto border-t border-pf-border/50 bg-[#050c16] px-4 py-1.5 md:hidden"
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
                  ? 'bg-pf-blumine/70 text-white ring-1 ring-pf-picton/45'
                  : 'text-[#b7cde2] hover:bg-pf-elephant hover:text-white'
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
