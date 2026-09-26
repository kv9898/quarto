/*
 * Temporary focus diagnostics for the cursor restoration investigation.
 */
export function traceEditorFocus(event: string, detail: object = {}) {
  const active = document.activeElement;
  window.dispatchEvent(new CustomEvent('quarto-focus-trace', {
    detail: JSON.stringify({
      time: Date.now(), event, documentFocused: document.hasFocus(),
      visibility: document.visibilityState,
      activeElement: active ? `${active.tagName}.${active.className}` : null,
      ...detail,
    }),
  }));
}
