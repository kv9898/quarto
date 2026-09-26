/*
 * Temporary focus diagnostics for the cursor restoration investigation.
 */
import { createWriteStream } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { window } from 'vscode';

export function createFocusTrace() {
  const file = path.join(tmpdir(), `quarto-focus-trace-${process.pid}-${Date.now()}.jsonl`);
  const output = window.createOutputChannel('Quarto Focus Trace');
  const stream = createWriteStream(file, { flags: 'wx' });
  stream.on('error', error => output.appendLine(`Trace file error: ${error.message}`));
  output.appendLine(`Diagnostic build: focus-trace-v3-direct. Log: ${file}`);
  return {
    record(event: string, detail: object = {}) {
      const line = JSON.stringify({ received: Date.now(), event, ...detail });
      output.appendLine(line);
      if (!stream.destroyed) stream.write(line + '\n');
    },
    dispose() { stream.end(); output.dispose(); },
  };
}
