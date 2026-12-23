import path from 'node:path';
import { argv, pid } from 'node:process';
import { DEFAULT_CLOCK, op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { writeAtomicFile } from '@better-effect/zf-host-node';
import { standardInput } from './airlocks/http.ts';
import { hookEventOf, slimEvent, spoolName } from './model/hook.ts';

function entryOf(folder: string): Op<void> {
  return op('chat-bridge-hook')(async () => {
    const text = await standardInput()({});
    if (folder === '' || text.kind !== 'ok') return;
    const event = hookEventOf(text.value, parseJson);
    if (event.kind !== 'ok') return;
    const file = path.join(folder, spoolName(DEFAULT_CLOCK.now(), event.value.session));
    await writeAtomicFile(file, slimEvent(event.value), pid)({});
  });
}

runMain(entryOf(argv[2] ?? ''), { report: false });
