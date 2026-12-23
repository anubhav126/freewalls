import { useLayoutEffect, useRef, type RefObject } from 'react';

interface DialogOptions {
  open: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusSelector?: string;
  resolveFallbackFocus?: (
    doc: Document,
    canFocusElement: (el: HTMLElement | null | undefined) => boolean,
  ) => HTMLElement | null;
  trapFocus?: boolean;
  closeOnEscape?: boolean;
}

export function isEditableElement(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  if (!element?.tagName) return false;
  const role = element.getAttribute?.('role')?.trim().toLowerCase();
  const editable = element.getAttribute?.('contenteditable')?.trim().toLowerCase();
  return /^(input|textarea|select)$/i.test(element.tagName) ||
    Boolean(element.isContentEditable) ||
    editable === '' || editable === 'true' || editable === 'plaintext-only' ||
    role === 'textbox' || role === 'searchbox' || role === 'combobox';
}

function canFocus(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el?.isConnected || el.matches(':disabled') || el.closest('[inert],[hidden],[aria-hidden="true"]')) {
    return false;
  }
  // Layout excludes display:none ancestors; :disabled also handles disabled fieldsets.
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
}

function tabStops(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(
    'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],[contenteditable],summary',
  );
  return Array.from(candidates).filter(el =>
    (el.tabIndex >= 0 || (el.isContentEditable && !el.hasAttribute('tabindex'))) && canFocus(el),
  );
}

// Block sibling branches at every level, not the React root containing the dialog.
// Only the topmost dialog owns the lock, so a sibling lightbox can replace it.
function isolate(container: HTMLElement) {
  const { body } = container.ownerDocument;
  const overflow = body.style.overflow;
  if (getComputedStyle(container).position === 'fixed') body.style.overflow = 'hidden';
  const locked = new Map<Element, string | null>();
  function lockSiblings() {
    for (let node = container; node !== body && node.parentElement; node = node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling === node || sibling.matches('script,style,link,template,[inert]')) continue;
        locked.set(sibling, sibling.getAttribute('aria-hidden'));
        sibling.setAttribute('inert', '');
        sibling.setAttribute('aria-hidden', 'true');
      }
    }
  }
  lockSiblings();
  // Include siblings mounted later, such as a newly loaded gallery or a toast.
  const observer = new MutationObserver(lockSiblings);
  for (let node = container; node !== body && node.parentElement; node = node.parentElement) {
    observer.observe(node.parentElement, { childList: true });
  }
  return () => {
    observer.disconnect();
    body.style.overflow = overflow;
    for (const [sibling, ariaHidden] of locked) {
      sibling.removeAttribute('inert');
      if (ariaHidden === null) sibling.removeAttribute('aria-hidden');
      else sibling.setAttribute('aria-hidden', ariaHidden);
    }
  };
}

interface Dialog {
  container: HTMLElement;
  opener: HTMLElement | null;
  release: () => void;
}

const stack: Dialog[] = [];

export function activateAccessibleDialog(container: HTMLElement, options: () => DialogOptions) {
  const doc = container.ownerDocument;
  const active = doc.activeElement;
  const opener = options().restoreFocusRef?.current ??
    (active instanceof HTMLElement && active !== doc.body && !container.contains(active) ? active : null);
  stack.at(-1)?.release();
  const initial = options().initialFocusRef?.current;
  // Focus before hiding the opener's subtree from assistive technologies.
  const start = canFocus(initial) && container.contains(initial) ? initial : tabStops(container)[0] ?? container;
  start.focus({ preventScroll: true });
  const dialog = { container, opener, release: isolate(container) };
  stack.push(dialog);

  const handleKey = (event: KeyboardEvent) => {
    if (stack.at(-1) !== dialog || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    const { onClose, closeOnEscape, trapFocus } = options();
    if (event.key === 'Escape' && closeOnEscape !== false) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onClose();
    }
    if (event.key !== 'Tab' || trapFocus === false || event.ctrlKey || event.altKey || event.metaKey) return;
    const stops = tabStops(container);
    const index = stops.indexOf(doc.activeElement as HTMLElement);
    // The browser handles interior stops. Wrap at a boundary or after losing focus.
    if (index < 0 || index === (event.shiftKey ? 0 : stops.length - 1)) {
      event.preventDefault();
      // Let the dialog's scroll area reveal off-screen controls when wrapping.
      (stops[event.shiftKey ? stops.length - 1 : 0] ?? container).focus();
    }
  };
  doc.addEventListener('keydown', handleKey, true);

  return () => {
    const index = stack.indexOf(dialog);
    if (index < 0) return;
    doc.removeEventListener('keydown', handleKey, true);
    stack.splice(index, 1);
    const parent = stack[index];
    if (parent) {
      // The parent was released when the child opened. Restore its isolation
      // and focus before the child container disappears.
      dialog.release();
      parent.opener = dialog.opener;
      parent.release = isolate(parent.container);
      const target = dialog.opener;
      if (canFocus(target) && parent.container.contains(target)) {
        target.focus({ preventScroll: true });
      } else {
        (tabStops(parent.container)[0] ?? parent.container).focus({ preventScroll: true });
      }
      return;
    }
    dialog.release();
    const outer = stack.at(-1);
    const target = dialog.opener;
    if (canFocus(target) && (!outer || outer.container.contains(target))) {
      target.focus({ preventScroll: true });
    } else if (outer) {
      (tabStops(outer.container)[0] ?? outer.container).focus({ preventScroll: true });
    } else {
      const resolved = options().resolveFallbackFocus?.(doc, canFocus);
      if (canFocus(resolved)) {
        resolved.focus({ preventScroll: true });
      } else {
        const gallery = doc.querySelector<HTMLElement>(options().fallbackFocusSelector ?? '#gallery-results');
        if (canFocus(gallery)) gallery.focus({ preventScroll: true });
      }
    }
    if (outer) outer.release = isolate(outer.container);
  };
}

export function useAccessibleDialog(options: DialogOptions): void {
  const latest = useRef(options);
  useLayoutEffect(() => { latest.current = options; });
  const { open, containerRef } = options;
  useLayoutEffect(() => {
    if (open && containerRef.current) {
      return activateAccessibleDialog(containerRef.current, () => latest.current);
    }
  }, [open, containerRef]);
}
