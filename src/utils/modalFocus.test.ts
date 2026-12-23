import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { UnavailableWallpaperModal } from '../components/UnavailableWallpaperModal';
import { activateAccessibleDialog, isEditableElement } from './modalFocus';

test('arrow shortcuts ignore editing targets and tolerate non-element event targets', () => {
  for (const target of [null, undefined, {}, { tagName: 'BUTTON' }]) {
    assert.equal(isEditableElement(target as EventTarget | null), false);
  }
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    assert.equal(isEditableElement({ tagName } as unknown as EventTarget), true);
  }
  for (const role of ['textbox', ' SearchBox ', 'combobox']) {
    const el = { tagName: 'DIV', getAttribute: (key: string) => key === 'role' ? role : null };
    assert.equal(isEditableElement(el as unknown as EventTarget), true);
  }
  for (const value of ['', 'true', 'plaintext-only', 'false']) {
    const parentElement = { tagName: 'DIV', getAttribute: () => value };
    const text = { nodeType: 3, parentElement } as unknown as EventTarget;
    assert.equal(isEditableElement(text), value !== 'false');
  }
});

// Model only the DOM surface the controller needs. The browser handles ordinary
// Tab moves, so assert when the controller takes over and when it stays out.
function fixture(t: test.TestContext) {
  const doc = Object.assign(new EventTarget(), {
    activeElement: null as Item | null,
    querySelector: (selector: string) => selector === '#gallery-results' ? gallery : null,
  });
  class Item {
    ownerDocument = doc;
    children: Item[] = [];
    attrs = new Map<string, string>();
    isConnected = true;
    tabIndex = 0;
    style = { overflow: 'auto', visibility: 'visible', position: 'fixed' };
    constructor(public parentElement?: Item) { parentElement?.children.push(this); }
    setAttribute(key: string, value: string) { this.attrs.set(key, value); }
    getAttribute(key: string) { return this.attrs.get(key) ?? null; }
    removeAttribute(key: string) { this.attrs.delete(key); }
    matches(selector: string) { return this.attrs.has(selector === ':disabled' ? 'disabled' : 'inert'); }
    closest(): boolean {
      return this.attrs.has('inert') || this.attrs.has('hidden') ||
        this.attrs.get('aria-hidden') === 'true' || Boolean(this.parentElement?.closest());
    }
    contains(item: Item) { return this.children.includes(item); }
    getClientRects() { return this.attrs.has('collapsed') ? [] : [1]; }
    querySelectorAll() { return this.children; }
    focus() { doc.activeElement = this; }
  }
  const body = new Item();
  Object.assign(doc, { body });
  const root = new Item(body);
  const gallery = new Item(root);
  gallery.setAttribute('aria-hidden', 'false');
  const trigger = new Item(gallery);
  const detail = new Item(root);
  const close = new Item(detail);
  const asEl = (el: Item) => el as unknown as HTMLElement;
  const globals = {
    HTMLElement: Item,
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle: (el: Item) => el.style,
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  function press(key: string, shiftKey = false, isComposing = false) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey, isComposing });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  }
  const closed: Item[] = [];
  function open(
    dialog: Item,
    initial?: Item,
    restore?: Item,
    resolveFallbackFocus?: (
      docArg: Document,
      canFocusEl: (el: HTMLElement | null | undefined) => boolean,
    ) => HTMLElement | null,
  ) {
    const release = activateAccessibleDialog(asEl(dialog), () => ({
      open: true,
      onClose: () => closed.push(dialog),
      containerRef: { current: asEl(dialog) },
      initialFocusRef: { current: initial ? asEl(initial) : null },
      restoreFocusRef: { current: restore ? asEl(restore) : null },
      resolveFallbackFocus,
    }));
    t.after(release);
    return release;
  }
  return { Item, doc, body, root, gallery, trigger, detail, close, open, press, closed, asEl };
}

test('open, wrap, recover lost focus, and cope with disappearing or disabled controls', t => {
  const { Item, doc, body, root, gallery, trigger, detail, close, open, press } = fixture(t);
  const alreadyInert = new Item(body);
  alreadyInert.setAttribute('inert', '');
  const last = new Item(detail);
  for (const name of ['disabled', 'inert', 'hidden', 'aria-hidden', 'collapsed']) {
    new Item(detail).setAttribute(name, 'true');
  }
  new Item(detail).tabIndex = -1;
  new Item(detail).style.visibility = 'hidden';
  trigger.focus();
  const release = open(detail, last);
  assert.equal(doc.activeElement, last);
  assert.equal(gallery.attrs.has('inert'), true);
  assert.equal(root.attrs.has('inert'), false);
  assert.equal(body.style.overflow, 'hidden');
  assert.equal(press('Tab'), true);
  assert.equal(doc.activeElement, close);
  assert.equal(press('Tab'), false);
  assert.equal(press('Tab', true), true);
  assert.equal(doc.activeElement, last);
  body.focus();
  assert.equal(press('Tab', true), true);
  assert.equal(doc.activeElement, last);
  last.isConnected = false;
  assert.equal(press('Tab'), true);
  assert.equal(doc.activeElement, close);
  assert.equal(press('Tab'), true);
  close.isConnected = false;
  assert.equal(press('Tab'), true);
  assert.equal(doc.activeElement, detail);
  release();
  release();
  assert.equal(doc.activeElement, trigger);
  assert.equal(gallery.attrs.has('inert'), false);
  assert.equal(gallery.getAttribute('aria-hidden'), 'false');
  assert.equal(alreadyInert.attrs.has('inert'), true);
  assert.equal(body.style.overflow, 'auto');
  assert.equal(press('Escape'), false);
});

test('only the top layer handles Escape; unmounting the trigger restores the gallery', t => {
  const { Item, doc, root, gallery, trigger, detail, close, open, press, closed } = fixture(t);
  const zoom = new Item(detail);
  const lightbox = new Item(root);
  const exit = new Item(lightbox);
  const release = open(detail, close, trigger);
  zoom.focus();
  const releaseZoom = open(lightbox);
  assert.equal(doc.activeElement, exit);
  assert.equal(detail.attrs.has('inert'), true);
  assert.equal(press('Escape', false, true), false);
  assert.equal(press('Escape'), true);
  assert.deepEqual(closed, [lightbox]);
  releaseZoom();
  assert.equal(doc.activeElement, zoom);
  assert.equal(gallery.attrs.has('inert'), true);
  assert.equal(press('Escape'), true);
  assert.deepEqual(closed, [lightbox, detail]);
  trigger.isConnected = false;
  release();
  assert.equal(doc.activeElement, gallery);
});

test('closing a nested dialog restores the outer dialog isolation and focus', t => {
  const { Item, doc, root, gallery, trigger, detail, open, press } = fixture(t);
  const zoom = new Item(detail);
  const lightbox = new Item(root);
  const exit = new Item(lightbox);
  trigger.focus();
  const releaseDetail = open(detail, zoom);
  zoom.focus();
  const releaseLightbox = open(lightbox, exit, zoom);

  assert.equal(doc.activeElement, exit);
  assert.equal(detail.attrs.has('inert'), true);
  assert.equal(gallery.attrs.has('inert'), true);
  releaseLightbox();

  assert.equal(doc.activeElement, zoom);
  assert.equal(detail.attrs.has('inert'), false);
  assert.equal(gallery.attrs.has('inert'), true);
  assert.equal(press('Escape'), true);
  releaseDetail();
});

test('direct entry falls back to gallery; simultaneous layer teardown returns to outer trigger', t => {
  const { Item, doc, body, root, gallery, trigger, detail, open } = fixture(t);
  body.focus();
  open(detail)();
  assert.equal(doc.activeElement, gallery);
  trigger.focus();
  const outer = open(detail);
  const inner = open(new Item(root));
  outer();
  assert.equal(gallery.attrs.has('inert'), true);
  inner();
  assert.equal(doc.activeElement, trigger);
});

test('resolveFallbackFocus recovers remounted card trigger after reload or falls back safely to #gallery-results', t => {
  const { Item, doc, body, gallery, trigger, detail, close, open, asEl } = fixture(t);
  const remountedTrigger = new Item(gallery);
  body.focus();
  open(detail, close, undefined, (_d, canFocusEl) =>
    canFocusEl(asEl(remountedTrigger)) ? asEl(remountedTrigger) : null,
  )();
  assert.equal(doc.activeElement, remountedTrigger);

  // If resolved trigger is disabled/unfocusable, fall back cleanly to #gallery-results
  remountedTrigger.setAttribute('disabled', '');
  trigger.isConnected = false;
  body.focus();
  open(detail, close, trigger, (_d, canFocusEl) =>
    canFocusEl(asEl(remountedTrigger)) ? asEl(remountedTrigger) : null,
  )();
  assert.equal(doc.activeElement, gallery);
});

test('UnavailableWallpaperModal renders accessible recovery markup for not-found and offline states', () => {
  const noop = () => {};
  const notFoundHtml = renderToStaticMarkup(
    createElement(UnavailableWallpaperModal, {
      status: 'not-found',
      wallpaperId: 'missing-wp',
      onClose: noop,
    }),
  );
  assert.match(notFoundHtml, /role="dialog"/);
  assert.match(notFoundHtml, /aria-modal="true"/);
  assert.match(notFoundHtml, /Wallpaper unavailable/);
  assert.match(notFoundHtml, /Browse gallery/);
  assert.doesNotMatch(notFoundHtml, /Try again/);

  const offlineHtml = renderToStaticMarkup(
    createElement(UnavailableWallpaperModal, {
      status: 'offline',
      wallpaperId: 'offline-wp',
      onClose: noop,
      onRetry: noop,
    }),
  );
  assert.match(offlineHtml, /Unable to load wallpaper offline/);
  assert.match(offlineHtml, /Browse gallery/);
  assert.match(offlineHtml, /Try again/);

  const errorHtml = renderToStaticMarkup(
    createElement(UnavailableWallpaperModal, {
      status: 'error',
      wallpaperId: 'err-wp',
      onClose: noop,
      onRetry: noop,
    }),
  );
  assert.match(errorHtml, /Could not load wallpaper right now/);
  assert.match(errorHtml, /Try again/);

  const retryingHtml = renderToStaticMarkup(
    createElement(UnavailableWallpaperModal, {
      status: 'error',
      retrying: true,
      wallpaperId: 'err-wp',
      onClose: noop,
      onRetry: noop,
    }),
  );
  assert.match(retryingHtml, /Retrying…/);
  assert.match(retryingHtml, /aria-busy="true"/);
  assert.match(retryingHtml, /disabled=""/);
});
