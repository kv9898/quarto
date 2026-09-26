/*
 * index.ts
 *
 * Copyright (C) 2022-2026 by Posit Software, PBC
 */

import React from "react";
import { traceEditorFocus } from "editor";
import { createRoot } from 'react-dom/client';

import * as uuid from "uuid";

import 'vscode-webview';

import { addEditor, initEditorTranslations, initializeStore, setEditorTheme } from 'editor-ui';

import { App } from "./App";
import { visualEditorHostClient, visualEditorJsonRpcRequestTransport } from './sync';
import { editorThemeFromStore } from "./theme";

import "editor-ui/src/styles";
import "./styles.scss"

async function runEditor() {
  try {
    // init localization
    await initEditorTranslations();

    // connection to host
    const vscode = acquireVsCodeApi<unknown>();
    window.addEventListener('quarto-focus-trace', event => {
      if (event instanceof CustomEvent && typeof event.detail === 'string') {
        vscode.postMessage({ type: 'quarto-focus-trace', trace: event.detail });
      }
    });
    for (const type of ['focus', 'blur', 'focusin', 'focusout', 'pageshow', 'pagehide']) {
      window.addEventListener(type, event => {
        traceEditorFocus(`dom.${type}`, {
          target: event.target instanceof Element ? event.target.tagName : 'window',
        });
      }, true);
    }
    document.addEventListener('visibilitychange', () => traceEditorFocus('dom.visibilitychange'));
    document.addEventListener('keydown', () => traceEditorFocus('dom.keydown'), true);
    document.addEventListener('selectionchange', () => traceEditorFocus('dom.selectionchange'));
    traceEditorFocus('webview.ready', { build: 'focus-trace-v3-direct' });
    const request = visualEditorJsonRpcRequestTransport(vscode)
    const host = visualEditorHostClient(vscode, request);

    // get host context
    const context = await host.getHostContext();

    // initialize store and read initial prefs
    const store = await initializeStore(request);

    // create editor id
    const editorId = uuid.v4();
    store.dispatch(addEditor(editorId));

    // render
    const root = createRoot(document.getElementById('root')!);
    setEditorTheme(editorThemeFromStore(store));
    root.render(<App store={store} editorId={editorId} host={host} context={context} request={request}/>);
  } catch (error) {
    console.error(error);
  }
}

runEditor();


