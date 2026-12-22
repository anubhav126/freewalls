import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  Aperture,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import {
  EDITORIAL_CONTENT,
  HOME_SHARE_LINKS,
  type EditorialAction,
  type EditorialPillarIcon,
  type EditorialSegment,
  type SocialShareLink,
} from '../data/seoContent';

interface EditorialSectionProps {
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void;
  onCopySiteLink: () => void;
}

const PILLAR_ICONS: Record<EditorialPillarIcon, typeof Download> = {
  download: Download,
  shield: ShieldCheck,
  aperture: Aperture,
};

const SOCIAL_SHORT_LABELS: Record<SocialShareLink['id'], string> = {
  x: 'X',
  reddit: 'Reddit',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
};

const SOCIAL_ICON_PATHS: Record<SocialShareLink['id'], readonly string[]> = {
  x: [
    'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  ],
  reddit: [
    'M14.238 15.348c.085.084.085.221 0 .306-.465.462-1.194.687-2.238.687-1.044 0-1.773-.225-2.238-.687a.216.216 0 0 1 0-.306.216.216 0 0 1 .306 0c.377.377 1.015.561 1.932.561.917 0 1.555-.184 1.932-.561a.216.216 0 0 1 .306 0zm-4.432-1.913a.84.84 0 1 0 0-1.68.84.84 0 0 0 0 1.68zm4.388-.84a.84.84 0 1 1-1.68 0 .84.84 0 0 1 1.68 0z',
    'M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm5.822 10.97c.022.148.034.3.034.455 0 2.317-2.697 4.197-6.023 4.197-3.326 0-6.023-1.88-6.023-4.197 0-.157.013-.312.036-.464a1.464 1.464 0 0 1-.606-1.186 1.469 1.469 0 0 1 2.495-1.05c1.042-.734 2.463-1.202 4.035-1.258l.76-3.575a.312.312 0 0 1 .37-.24l2.523.535a1.044 1.044 0 1 1-.146.63l-2.189-.464-.656 3.09c1.547.068 2.944.534 3.971 1.258a1.469 1.469 0 0 1 2.494 1.051c0 .485-.235.915-.596 1.182-.017.014-.035.027-.054.04z',
  ],
  linkedin: [
    'M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z',
  ],
  facebook: [
    'M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z',
  ],
};

function SocialBrandIcon({ id }: { id: SocialShareLink['id'] }) {
  return (
    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true">
      {SOCIAL_ICON_PATHS[id].map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
}

function handleInternalNavClick(
  e: MouseEvent<HTMLAnchorElement>,
  path: '/desktop' | '/phone',
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void,
) {
  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
    e.preventDefault();
    onSelectOrientation(path === '/desktop' ? 'landscape' : 'portrait');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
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
          onClick={(e) => handleInternalNavClick(e, seg.path, onSelectOrientation)}
          className="font-medium text-zinc-950 dark:text-zinc-100 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors no-underline"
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
        className="font-medium text-zinc-950 dark:text-zinc-100 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors no-underline"
      >
        {seg.label}
      </a>
    );
  });
}

function renderActionLink(
  action: EditorialAction,
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void,
) {
  const baseClass =
    'group/link flex items-center justify-between gap-2 rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-zinc-50/75 dark:bg-zinc-900/50 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors no-underline';

  if (action.type === 'internal') {
    return (
      <a
        key={action.path}
        href={action.path}
        onClick={(e) => handleInternalNavClick(e, action.path, onSelectOrientation)}
        className={baseClass}
      >
        <span>{action.label}</span>
        <ArrowRight
          className="w-3.5 h-3.5 shrink-0 text-zinc-400 group-hover/link:text-zinc-900 dark:group-hover/link:text-zinc-100 group-hover/link:translate-x-0.5 transition-all"
          aria-hidden="true"
        />
      </a>
    );
  }

  return (
    <a
      key={action.href}
      href={action.href}
      target="_blank"
      rel="noopener noreferrer"
      className={baseClass}
    >
      <span>{action.label}</span>
      <ArrowUpRight
        className="w-3.5 h-3.5 shrink-0 text-zinc-400 group-hover/link:text-zinc-900 dark:group-hover/link:text-zinc-100 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 transition-all"
        aria-hidden="true"
      />
    </a>
  );
}

export function EditorialSection({
  onSelectOrientation,
  onCopySiteLink,
}: EditorialSectionProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyClick = () => {
    onCopySiteLink();
    setCopied(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  return (
    <section
      aria-label="About Free Walls"
      className="border-t border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#09090B]"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-10">
        <div className="max-w-3xl space-y-3.5">
          <h2 className="font-display text-2xl sm:text-[28px] font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-tight">
            {EDITORIAL_CONTENT.heading}
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {renderSegments(EDITORIAL_CONTENT.intro, onSelectOrientation)}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6">
          {EDITORIAL_CONTENT.pillars.map((pillar, index) => {
            const Icon = PILLAR_ICONS[pillar.icon];
            const indexBadge = String(index + 1).padStart(2, '0');
            return (
              <article
                key={pillar.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111114] p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_-12px_rgba(0,0,0,0.06)] dark:shadow-[0_1px_0_rgba(255,255,255,0.03)_inset,0_12px_32px_-16px_rgba(0,0,0,0.6)] transition-colors"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-900 dark:text-zinc-100">
                      <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <span
                      aria-hidden="true"
                      className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500"
                    >
                      {indexBadge}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="font-display text-base sm:text-[17px] font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug">
                      {pillar.heading}
                    </h3>
                    {pillar.paragraphs.map((paragraph, pIdx) => (
                      <p
                        key={pIdx}
                        className="text-[13.5px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-[1.65]"
                      >
                        {renderSegments(paragraph, onSelectOrientation)}
                      </p>
                    ))}
                  </div>
                </div>

                {pillar.actions.length > 0 && (
                  <div className="pt-4 mt-5 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-col gap-2">
                    {pillar.actions.map((action) => renderActionLink(action, onSelectOrientation))}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <div className="social-share rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111114] px-5 py-4 sm:px-6 sm:py-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-700 dark:text-zinc-300">
              <Share2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              Like sharing ad-free photography? Spread Free Walls with photographers and setup enthusiasts.
            </p>
          </div>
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
                aria-label={item.label}
                title={item.label}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/75 dark:bg-zinc-900/60 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors no-underline"
              >
                <SocialBrandIcon id={item.id} />
                <span>{SOCIAL_SHORT_LABELS[item.id]}</span>
              </a>
            ))}
            <button
              type="button"
              onClick={handleCopyClick}
              aria-live="polite"
              className={
                copied
                  ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer'
                  : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors cursor-pointer'
              }
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
