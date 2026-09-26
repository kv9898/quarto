/*
 * node-view.ts
 *
 * Copyright (C) 2022 by Emergence Engineering (ISC License)
 * https://gitlab.com/emergence-engineering/prosemirror-codemirror-block
 * 
 * Copyright (C) 2022-2026 by Posit Software, PBC
 */


import { Node } from "prosemirror-model";
import { EditorView as PMEditorView, NodeView } from "prosemirror-view";
import { TextSelection } from "prosemirror-state";

import { EditorView } from "@codemirror/view";
import { EditorState, SelectionRange, Transaction } from "@codemirror/state";

import { 
  traceEditorFocus,
  CodeEditorNodeView, 
  CodeEditorNodeViews, 
  CodeViewOptions, 
  ExtensionContext 
} from "editor";

import { 
  createBehaviors,
  behaviorExtensions, 
  behaviorInit, 
  behaviorPmUpdate, 
  State,
  behaviorCleanup,
  behaviorCmUpdate, 
} from "./behaviors";

export const codeMirrorNodeView: (
  context: ExtensionContext,
  codeViewOptions: CodeViewOptions,
  nodeViews: CodeEditorNodeViews
) => (
  pmNode: Node,
  view: PMEditorView,
  getPos: (() => number) | boolean
) => NodeView = (context, codeViewOptions, nodeViews) => (pmNode, view, getPos) => {

  // track node
  let node = pmNode;

  // scoped state and function to allow behaviors to set it
  let updating = false;
  let escaping = false;
  const withState = (state: State, fn: () => void) => {
    const setState = (value: boolean) => {
      if (state === State.Updating) updating = value;
      if (state === State.Escaping) escaping = value;
    }
    setState(true);
    fn();
    setState(false);
  }

  // gap cursor pending state (set by the global nodeview click handler)
  let gapCursorPending = false;
  const setGapCursorPending = (pending: boolean) => {
    gapCursorPending = pending;
  }

  // track the last user selection in this code view so we can make it 
  // sticky for when prosemirror calls setSelection (e.g. on a refocus,
  // where by default it passes 0,0)
  let lastUserSelection: SelectionRange | undefined;

  // setup dom
  const dom = document.createElement("div");
  dom.classList.add('pm-code-editor');
  dom.classList.add('pm-codemirror-editor');
  dom.classList.add('pm-codemirror-editor-inactive');
  dom.classList.add(codeViewOptions.borderColorClass || 'pm-block-border-color');
  if (codeViewOptions.classes) {
    codeViewOptions.classes.forEach(className => dom.classList.add(className));
  }

  // create behaviors
  const behaviors = createBehaviors({
    dom,
    view,
    getPos,
    options: codeViewOptions,
    pmContext: context,
    withState
  })

  // editor state/extensions
  const state = EditorState.create({
    extensions: behaviorExtensions(behaviors),
    doc: node.textContent,
  });

  const codeMirrorView = new EditorView({
    state,
    dispatch: (tr) => {
      
      if (tr.selection) {
        traceEditorFocus('cm.selection.dispatch', {
          nodePos: typeof getPos === 'function' ? getPos() : null,
          updating, escaping, gapCursorPending,
          userEvent: tr.annotation(Transaction.userEvent) ?? null,
          docChanged: tr.docChanged,
          // Capture only unexplained resets, not ordinary typing or PM synchronization.
          resetStack: !updating && !tr.docChanged &&
            tr.startState.selection.main.anchor !== 0 &&
            tr.state.selection.main.anchor === 0 && tr.state.selection.main.head === 0
              ? new Error('CodeMirror selection reset').stack : undefined,
          before: tr.startState.selection.toJSON(), after: tr.state.selection.toJSON(),
          pmSelection: view.state.selection.toJSON(),
        });
      }
      // apply the update to codemirror
      codeMirrorView.update([tr]);

      // if this is a user operation (i.e. not initiated by us) then
      // reflect the update back into prosemirror
      if (!updating) {

        // perform prosemirror update
        const textUpdate = tr.state.toJSON().doc;
        valueChanged(textUpdate, node, getPos, view);
        forwardSelection(codeMirrorView, view, getPos);

        // track last user selection that isn't at the origin
        if (codeMirrorView.state.selection.main.anchor !== 0) {
          lastUserSelection = codeMirrorView.state.selection.main;
        }

      }

      behaviorCmUpdate(behaviors, tr, codeMirrorView, node);
    },
  });
  dom.append(codeMirrorView.dom);

  // Temporary experiment: avoid focusing the outer contenteditable on restoration.
  const focusDirectly = (event: Event) => {
    const selection = view.state.selection;
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (pos === undefined || !(selection instanceof TextSelection) ||
        selection.from < pos + 1 || selection.to > pos + 1 + node.content.size) return;
    event.preventDefault();
    traceEditorFocus('cm.focus.direct.before', { nodePos: pos });
    withState(State.Updating, () => {
      codeMirrorView.dispatch({ selection: {
        anchor: selection.anchor - pos - 1,
        head: selection.head - pos - 1,
      } });
      codeMirrorView.focus();
    });
    traceEditorFocus('cm.focus.direct.after', {
      nodePos: pos, selection: codeMirrorView.state.selection.toJSON(),
    });
  };
  dom.addEventListener('quarto-experiment-focus-code', focusDirectly);

  // initialize behaviors
  behaviorInit(behaviors, node, codeMirrorView);

  // track node view (this is done both so the outer editor can direct
  // commands at the currently active nodeview, as well as for click
  // detection between views for gap cursor handling)
  const cmNodeView : CodeEditorNodeView = {
    isFocused: () => codeMirrorView.hasFocus,
    getPos: typeof(getPos) === "function" ? getPos : (() => 0),
    dom,
    setGapCursorPending
  }; 
  nodeViews.add(cmNodeView);

  // return prosemirror nodeview 
  return {

    dom,
    
    selectNode() {
      traceEditorFocus('cm.selectNode', { selection: codeMirrorView.state.selection.toJSON() });
      codeMirrorView.focus();
    },

    stopEvent: () => true,

    setSelection: (anchor, head) => {
      traceEditorFocus('cm.setSelection', {
        nodePos: typeof getPos === 'function' ? getPos() : null,
        requested: { anchor, head }, lastUserSelection: lastUserSelection?.toJSON(),
        selection: codeMirrorView.state.selection.toJSON(),
        pmSelection: view.state.selection.toJSON(),
        cmFocused: codeMirrorView.hasFocus, escaping, gapCursorPending,
      });

      // if prosemirror attempts to set us to 0,0 (which it does on focus)
      // just restore our last user selection
      if (anchor === 0 && head === 0 && lastUserSelection) {
        anchor = lastUserSelection.anchor;
        head = lastUserSelection.head;
      }

      // set focus and forward selection unless our state precludes this 
      if (!escaping && !gapCursorPending) {
        codeMirrorView.focus();
        forwardSelection(codeMirrorView, view, getPos);
      }
     
      // reflect the prosemirror selection change into codemirror
      withState(State.Updating, () => {
        codeMirrorView.dispatch({
          selection: { anchor: anchor, head: head },
        });
      });
     
    },

    update: (updateNode) => {

      // if the node type changed, no update (standard prosemirror boilerplate)
      if (updateNode.type.name !== node.type.name) {
        return false;
      }
    
      // update node (track prevNode to pass to behaviors)
      const prevNode = node;
      node = updateNode;

      // apply change from update node
      const change = computeChange(codeMirrorView.state.doc.toString(), node.textContent);
      if (change) {
        withState(State.Updating, () => {
          codeMirrorView.dispatch({
            changes: {
              from: change.from,
              to: change.to,
              insert: change.text,
            },
            selection: { anchor: change.from + change.text.length },
          });
        });
      } 

      // trigger update for behaviors
      behaviorPmUpdate(behaviors, prevNode, updateNode, codeMirrorView);

      // success
      return true;
    },

    ignoreMutation: () => true,
    
    destroy: () => {
      dom.removeEventListener('quarto-experiment-focus-code', focusDirectly);
      behaviorCleanup(behaviors);
      nodeViews.remove(cmNodeView);
      codeMirrorView.destroy();
    },
  };
};


const computeChange = (oldVal: string, newVal: string) => {
  if (oldVal === newVal) return null;
  let start = 0;
  let oldEnd = oldVal.length;
  let newEnd = newVal.length;
  while (
    start < oldEnd &&
    oldVal.charCodeAt(start) === newVal.charCodeAt(start)
  )
    start += 1;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldVal.charCodeAt(oldEnd - 1) === newVal.charCodeAt(newEnd - 1)
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  return { from: start, to: oldEnd, text: newVal.slice(start, newEnd) };
}

const asProseMirrorSelection = (
  pmDoc: Node,
  cmView: EditorView,
  getPos: (() => number) | boolean
) => {
  const offset = (typeof getPos === "function" ? getPos() || 0 : 0) + 1;
  const anchor = cmView.state.selection.main.from + offset;
  const head = cmView.state.selection.main.to + offset;
  return TextSelection.create(pmDoc, anchor, head);
};


const forwardSelection = (
  cmView: EditorView,
  pmView: PMEditorView,
  getPos: (() => number) | boolean
) => {
  if (!cmView.hasFocus) return;
  const selection = asProseMirrorSelection(pmView.state.doc, cmView, getPos);
  if (!selection.eq(pmView.state.selection))
    pmView.dispatch(pmView.state.tr.setSelection(selection));
};

const valueChanged = (
  textUpdate: string,
  node: Node,
  getPos: (() => number) | boolean,
  view: PMEditorView
) => {
  const change = computeChange(node.textContent, textUpdate);
  if (change && typeof getPos === "function") {
    const start = getPos() + 1;

    const pmTr = view.state.tr;
    if (change.text) {
      pmTr.replaceWith(
        start + change.from,
        start + change.to,
        view.state.schema.text(change.text)
      );
    } else {
      pmTr.deleteRange(
        start + change.from,
        start + change.to
      )
    }
    view.dispatch(pmTr);
  }
};

