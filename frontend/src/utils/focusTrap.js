const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Restores focus to the previously active element only if it is still connected to the DOM.
 */
export function restoreFocusIfConnected(prevFocusRef) {
  const el = prevFocusRef?.current;
  if (el && el.isConnected && typeof el.focus === 'function') {
    el.focus();
  }
  if (prevFocusRef) {
    prevFocusRef.current = null;
  }
}

/**
 * Traps Tab and Shift+Tab keyboard focus within the given modal/drawer container element.
 */
export function trapFocusInContainer(e, containerEl) {
  if (e.key !== 'Tab' || !containerEl) return;
  const focusable = Array.from(containerEl.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (e.shiftKey) {
    if (document.activeElement === first || !containerEl.contains(document.activeElement)) {
      e.preventDefault();
      last.focus();
    }
  } else if (document.activeElement === last || !containerEl.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  }
}
