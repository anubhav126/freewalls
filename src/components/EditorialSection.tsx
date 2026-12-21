import { Share2 } from 'lucide-react';
import {
  EDITORIAL_CONTENT,
  HOME_SHARE_LINKS,
  type EditorialSegment,
} from '../data/seoContent';

interface EditorialSectionProps {
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void;
  onCopySiteLink: () => void;
}

function renderSegments(
  segments: EditorialSegment[],
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void,
) {
  return segments.map((seg, idx) => {
    if (seg.type === 'text') {
      return <span key={idx}>{seg.value}</span>;
    }
    if (seg.type === 'strong') {
      return (
        <strong key={idx} className="font-semibold text-zinc-900 dark:text-zinc-100">
          {seg.value}
        </strong>
      );
    }
    if (seg.type === 'internal') {
      return (
        <a
          key={idx}
          href={seg.path}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onSelectOrientation(seg.path === '/desktop' ? 'landscape' : 'portrait');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }
          }}
          className="font-medium text-zinc-900 dark:text-zinc-100 underline underline-offset-2 decoration-zinc-300 dark:decoration-zinc-700 hover:decoration-zinc-900 dark:hover:decoration-zinc-100 transition-colors"
        >
          {seg.label}
        </a>
      );
    }
    return (
      <a
        key={idx}
        href={seg.href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-zinc-900 dark:text-zinc-100 underline underline-offset-2 decoration-zinc-300 dark:decoration-zinc-700 hover:decoration-zinc-900 dark:hover:decoration-zinc-100 transition-colors"
      >
        {seg.label}
      </a>
    );
  });
}

export function EditorialSection({
  onSelectOrientation,
  onCopySiteLink,
}: EditorialSectionProps) {
  return (
    <section
      aria-label="About Free Walls"
      className="border-t border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#09090B]"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <div className="max-w-3xl space-y-3">
          <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {EDITORIAL_CONTENT.heading}
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {renderSegments(EDITORIAL_CONTENT.intro, onSelectOrientation)}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
          {EDITORIAL_CONTENT.pillars.map((pillar) => (
            <div key={pillar.heading} className="space-y-3">
              <h3 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-100">
                {pillar.heading}
              </h3>
              {pillar.paragraphs.map((paragraph, pIdx) => (
                <p
                  key={pIdx}
                  className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed"
                >
                  {renderSegments(paragraph, onSelectOrientation)}
                </p>
              ))}
            </div>
          ))}
        </div>

        <div className="social-share pt-6 border-t border-zinc-200/80 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Like sharing ad-free photography? Spread Free Walls with photographers and setup enthusiasts.
          </p>
          <div
            aria-label="Share Free Walls on social media"
            className="flex flex-wrap items-center gap-2"
          >
            {HOME_SHARE_LINKS.map((item) => (
              <a
                key={item.id}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
              >
                {item.label}
              </a>
            ))}
            <button
              type="button"
              onClick={onCopySiteLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy link</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
