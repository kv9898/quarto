/*
 * Temporary focus diagnostics for the cursor restoration investigation.
 */
export function traceEditorFocus(event: string, detail: object = {}) {
  const active = document.activeElement;
  const selection = document.getSelection();
  // Describe DOM positions without recording document text.
  const describeNode = (node: Node | null) => {
    if (!node) return null;
    const element = node instanceof Element ? node : node.parentElement;
    return {
      node: node.nodeName,
      element: element ? `${element.tagName}.${element.className}` : null,
      codeEditor: !!element?.closest('.cm-content'),
    };
  };
  window.dispatchEvent(new CustomEvent('quarto-focus-trace', {
    detail: JSON.stringify({
      time: Date.now(), event, documentFocused: document.hasFocus(),
      visibility: document.visibilityState,
      activeElement: active ? `${active.tagName}.${active.className}` : null,
      domSelection: selection ? {
        anchor: describeNode(selection.anchorNode), anchorOffset: selection.anchorOffset,
        focus: describeNode(selection.focusNode), focusOffset: selection.focusOffset,
        collapsed: selection.isCollapsed,
      } : null,
      ...detail,
    }),
  }));
}
