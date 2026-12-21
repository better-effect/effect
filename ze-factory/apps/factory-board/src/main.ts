import { errorMessage } from '@better-effect/kernel/guards';
import { startBoard } from './airlocks/dom.ts';
import { renderFailure } from './view/page.ts';

function main(): void {
  const started = startBoard(globalThis);
  if (started.kind === 'ok') return;
  const root = globalThis.document.getElementById('board') ?? globalThis.document.body;
  const message = started.kind === 'failure' ? started.error.message : errorMessage(started.defect);
  root.innerHTML = renderFailure(message);
}

main();
