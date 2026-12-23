import { ArrowLeft } from 'lucide-react';
import {
  LEGAL_CONTACT_EMAIL,
  PRIVACY_POLICY,
  TERMS_OF_SERVICE,
  type LegalDocKind,
} from '../data/legalContent';

interface LegalPageProps {
  kind: LegalDocKind;
  onNavigateHome: () => void;
  onNavigateDoc: (kind: LegalDocKind) => void;
}

export function LegalPage({ kind, onNavigateHome, onNavigateDoc }: LegalPageProps) {
  const doc = kind === 'privacy' ? PRIVACY_POLICY : TERMS_OF_SERVICE;
  const otherKind: LegalDocKind = kind === 'privacy' ? 'terms' : 'privacy';
  const otherLabel = kind === 'privacy' ? 'Terms of Service' : 'Privacy Policy';
  const otherHref = kind === 'privacy' ? '/terms' : '/privacy';

  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
      <div className="space-y-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <a
          href="/"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onNavigateHome();
            }
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Free Walls</span>
        </a>

        <div className="space-y-2">
          <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
            Last updated {doc.lastUpdated}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {doc.title}
          </h1>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {doc.intro}
          </p>
        </div>
      </div>

      <div className="space-y-7">
        {doc.sections.map((section, idx) => (
          <section
            key={section.heading}
            id={kind === 'terms' && idx === 0 ? 'terms-use' : undefined}
            className="space-y-2.5 scroll-mt-20"
          >
            <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-100">
              {section.heading}
            </h2>
            {section.paragraphs.map((para, pIdx) => (
              <p
                key={pIdx}
                className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed"
              >
                {para}
              </p>
            ))}
          </section>
        ))}
      </div>

      <div className="pt-6 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
        <span>
          Contact:{' '}
          <a
            href={`mailto:${LEGAL_CONTACT_EMAIL}`}
            className="font-medium text-zinc-900 dark:text-zinc-200 hover:underline"
          >
            {LEGAL_CONTACT_EMAIL}
          </a>
        </span>

        <a
          href={otherHref}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onNavigateDoc(otherKind);
            }
          }}
          className="font-medium text-zinc-900 dark:text-zinc-200 hover:underline"
        >
          Read {otherLabel} →
        </a>
      </div>
    </article>
  );
}
