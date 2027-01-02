import { argv, cwd, stderr } from 'node:process';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { dropIncompleteBuildInfo } from './build-info-check.ts';

function reportDropped(args: readonly string[], folder: string): void {
  const dropped = dropIncompleteBuildInfo(args, folder);
  const lines =
    dropped.kind === 'ok' ? dropped.value : [`build-info-check: ${outcomeMessage(dropped)}`];
  for (const line of lines) stderr.write(`${line}\n`);
}

reportDropped(argv.slice(2), cwd());
