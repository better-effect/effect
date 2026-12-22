import { errorMessage } from '@better-effect/kernel/guards';
import { startBoard } from './airlocks/dom.ts';
import { indexedDBStore } from './airlocks/store.ts';
import { NO_STORE } from './reader/poll.ts';
import { renderFailure } from './view/page.ts';

function main(): void {
  const opened = indexedDBStore(globalThis);
  const store = opened.kind === 'ok' ? opened.value : NO_STORE;
  const started = startBoard(globalThis, store);
  if (started.kind === 'ok') return;
  const root = globalThis.document.getElementById('board') ?? globalThis.document.body;
  const message = started.kind === 'failure' ? started.error.message : errorMessage(started.defect);
  root.innerHTML = renderFailure(message);
}

main();
