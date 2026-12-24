import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

interface ExampleImageItem {
  id: string;
  title: string;
  filename: string;
  src: string;
  caption: string;
}

const EXAMPLE_IMAGES: ExampleImageItem[] = [
  {
    id: 'docker-tab',
    title: 'Main Builder & Live Log',
    filename: 'public/assets/examples/docker-tab.png',
    src: '/assets/examples/docker-tab.png',
    caption: 'Release selector, Local ISO/IMG or Auto-Download URL, console mode, live build log, and container toolchain health.',
  },
  {
    id: 'presets-section',
    title: 'Build Presets & Templates',
    filename: 'public/assets/examples/presets-section.png',
    src: '/assets/examples/presets-section.png',
    caption: 'Save reusable browser profiles, import/export JSON configs, and apply starter templates for 2.9.2 or 26.10-BETA.',
  },
  {
    id: 'guide-tab',
    title: 'Setup, QEMU & Flashing Guide',
    filename: 'public/assets/examples/guide-tab.png',
    src: '/assets/examples/guide-tab.png',
    caption: 'Docker Compose (GHCR), source build, single docker run command, end-to-end walkthrough, and QEMU/dd commands.',
  },
];

export function UiExamplesGallery() {
  const [missingIds, setMissingIds] = useState<Record<string, boolean>>({});

  return (
    <section aria-labelledby="ui-examples-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="ui-examples-heading" className="font-display text-lg font-bold tracking-tight text-white">
            UI Examples
          </h2>
          <p className="mt-0.5 text-xs text-pf-muted">
            Static screenshots loaded from{' '}
            <code className="font-mono text-pf-picton">public/assets/examples/</code>. Missing files show placeholders cleanly until added.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {EXAMPLE_IMAGES.map((item) => {
          const isMissing = Boolean(missingIds[item.id]);
          return (
            <figure
              key={item.id}
              className="flex flex-col overflow-hidden rounded-xl border border-pf-border bg-pf-surface"
            >
              <div className="relative aspect-video w-full overflow-hidden border-b border-pf-border/70 bg-[#04080e]">
                {isMissing ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-pf-blumine/70 bg-pf-recessed">
                      <ImageIcon className="h-5 w-5 text-pf-picton" aria-hidden="true" />
                    </div>
                    <p className="text-xs font-medium text-white">Screenshot placeholder</p>
                    <code className="max-w-full truncate rounded bg-[#07111d] px-2 py-0.5 font-mono text-[10px] text-pf-picton">
                      {item.filename}
                    </code>
                    <span className="text-[10px] text-pf-muted">Drop a 16:9 PNG to display here</span>
                  </div>
                ) : (
                  <img
                    src={item.src}
                    alt={`${item.title} — ${item.caption}`}
                    loading="lazy"
                    onError={() =>
                      setMissingIds((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }))
                    }
                    className="h-full w-full object-cover object-top"
                  />
                )}
              </div>
              <figcaption className="flex flex-1 flex-col gap-1 p-4">
                <span className="font-display text-sm font-semibold text-white">{item.title}</span>
                <span className="text-xs leading-relaxed text-pf-muted">{item.caption}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
