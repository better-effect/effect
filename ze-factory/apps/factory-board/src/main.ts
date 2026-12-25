import { mountBoard } from './view/app.tsx';
import { appearance, observeWorkspace } from './airlocks/workspace.ts';
import { errorMessage } from '@better-effect/kernel/guards';
import { startBoard } from './airlocks/dom.ts';
import { indexedDBStore } from './airlocks/store.ts';
import { NO_STORE } from './reader/poll.ts';

function main(): void {
  const opened = indexedDBStore(globalThis);
  const store = opened.kind === 'ok' ? opened.value : NO_STORE;
  const observer = observeWorkspace();
  const root = globalThis.document.getElementById('board') ?? globalThis.document.body;
  const app = mountBoard(root);
  const started = startBoard(
    globalThis,
    store,
    observer.kind === 'ok' ? observer.value : undefined,
    app,
  );
  if (started.kind === 'ok') {
    const theme = appearance();
    if (theme.kind === 'failure') console.warn(theme.error.message);
    return;
  }
  app.stop();
  const message = started.kind === 'failure' ? started.error.message : errorMessage(started.defect);
  root.textContent = `The board could not start: ${message}`;
}

main();
