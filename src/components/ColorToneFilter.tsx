import { useRef, type KeyboardEvent } from 'react';
import { COLOR_TONES, type ColorToneFilter as ColorToneFilterValue } from '../utils/paletteExtraction';

export interface ColorToneOption {
  value: ColorToneFilterValue;
  label: string;
  swatch: string;
}

export const COLOR_TONE_OPTIONS: readonly ColorToneOption[] = [
  {
    value: 'all',
    label: 'All',
    swatch: 'conic-gradient(from 45deg, #f97316, #eab308, #22c55e, #3b82f6, #a855f7, #f97316)',
  },
  { value: 'dark', label: 'Dark', swatch: '#18181b' },
  { value: 'light', label: 'Light', swatch: '#f4f4f5' },
  { value: 'warm', label: 'Warm', swatch: '#ea580c' },
  { value: 'cool', label: 'Cool', swatch: '#2563eb' },
  { value: 'vibrant', label: 'Vibrant', swatch: '#ec4899' },
  { value: 'pastel', label: 'Pastel', swatch: '#fbcfe8' },
  { value: 'monochrome', label: 'Monochrome', swatch: '#71717a' },
] as const;

const VALID_TONE_FILTERS = new Set<string>(COLOR_TONES);

export interface ColorToneFilterProps {
  value?: ColorToneFilterValue | string | null;
  onChange: (tone: ColorToneFilterValue) => void;
  className?: string;
}

function normalizeActiveTone(value: ColorToneFilterValue | string | null | undefined): ColorToneFilterValue {
  if (typeof value === 'string' && VALID_TONE_FILTERS.has(value)) {
    return value as ColorToneFilterValue;
  }
  return 'all';
}

/**
 * Accessible keyboard-navigable color & tone swatch filter bar.
 * Exposes `role="group"` with `aria-pressed` toggle buttons, visible text labels,
 * color swatch dots, a clear `All` / `Reset` control, and `focus-visible:ring-2` focus rings.
 */
export function ColorToneFilter({ value, onChange, className = '' }: ColorToneFilterProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const activeTone = normalizeActiveTone(value);

  const handleGroupKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;

    const buttons = Array.from(
      groupRef.current?.querySelectorAll<HTMLButtonElement>('button[data-tone-option]') ?? []
    );
    if (buttons.length === 0) return;

    const currentIndex = buttons.findIndex((btn) => btn === document.activeElement);
    let nextIndex = 0;

    if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    } else if (event.key === 'ArrowRight') {
      nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        currentIndex === -1 ? buttons.length - 1 : (currentIndex - 1 + buttons.length) % buttons.length;
    }

    event.preventDefault();
    buttons[nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label="Filter by color tone"
      onKeyDown={handleGroupKeyDown}
      className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
    >
      {COLOR_TONE_OPTIONS.map((option) => {
        const isActive = activeTone === option.value;
        return (
          <button
            key={option.value}
            type="button"
            data-tone-option={option.value}
            aria-pressed={isActive}
            onClick={() =>
              onChange(isActive && option.value !== 'all' ? 'all' : option.value)
            }
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-zinc-950 ${
              isActive
                ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                : 'bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
            }`}
          >
            <span
              aria-hidden="true"
              className="w-3 h-3 rounded-full shrink-0 border border-black/15 dark:border-white/20"
              style={{ background: option.swatch }}
            />
            <span>{option.label}</span>
          </button>
        );
      })}

      {activeTone !== 'all' && (
        <button
          type="button"
          onClick={() => onChange('all')}
          aria-label="Reset color tone filter"
          className="inline-flex items-center min-h-[34px] px-2.5 py-1 rounded-full text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
        >
          Reset
        </button>
      )}
    </div>
  );
}
