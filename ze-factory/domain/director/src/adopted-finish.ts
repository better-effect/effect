import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Log, RunFolderPort } from '@better-effect/zf-ports';
import { LEDGER_FILE, ledgerOf } from '@better-effect/zf-state';
import {
  ADOPTED_BODIES_FOLDER,
  ADOPTED_FILE,
  ADOPTED_LEDGER_FILE,
  ADOPTED_RESULT_FILE,
  ADOPT_FILE_MAX,
  adoptedOf,
} from '@better-effect/zf-claims';
import type { AdoptedRecord, Claimed } from '@better-effect/zf-claims';

export interface AdoptedPorts {
  readonly files: RunFolderPort;
  readonly log: Log;
}

type Run = Pick<Claimed, 'slot' | 'runId' | 'runDir' | 'issue'>;

interface Staged {
  readonly record: AdoptedRecord;
  readonly result: string;
  readonly ledger: string;
  readonly bodies: readonly { readonly name: string; readonly text: string }[];
}

function textOf(
  files: RunFolderPort,
  dir: string,
  name: string,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('adopted-read')(async (ctx) => {
    const read = await ctx.use(files.readSafe(dir, name, ADOPT_FILE_MAX));
    return read.kind === 'text' ? read.text : undefined;
  });
}

function stagedOf(files: RunFolderPort, runDir: string): Op<Staged | undefined, StateError> {
  return op<{ errors: StateError }>('adopted-staged')(async (ctx) => {
    const record = adoptedOf(await ctx.use(textOf(files, runDir, ADOPTED_FILE)));
    if (record?.status !== 'confirmed') return undefined;
    const result = await ctx.use(textOf(files, runDir, ADOPTED_RESULT_FILE));
    const ledger = await ctx.use(textOf(files, runDir, ADOPTED_LEDGER_FILE));
    if (result === undefined || ledger === undefined) return undefined;
    const bodies: { name: string; text: string }[] = [];
    for (const name of record.bodies) {
      const text = await ctx.use(textOf(files, runDir, `${ADOPTED_BODIES_FOLDER}/${name}`));
      if (text === undefined) return undefined;
      bodies.push({ name, text });
    }
    return { record, result, ledger, bodies };
  });
}

function doneCount(ledger: string): number {
  const done = ledgerOf(ledger).filter((entry) => entry.phase === 'done');
  return new Set(done.map((entry) => entry.index)).size;
}

export function activateAdopted(ports: AdoptedPorts, run: Run): Op<boolean, StateError> {
  return op<{ errors: StateError }>('adopted-activate')(async (ctx) => {
    const { files } = ports;
    const staged = await ctx.use(stagedOf(files, run.runDir));
    if (staged === undefined) return false;
    for (const body of staged.bodies) {
      await ctx.use(files.write(run.runDir, body.name, body.text));
    }
    await ctx.use(files.write(run.runDir, LEDGER_FILE, staged.ledger));
    await ctx.use(files.write(run.runDir, RUN_FILES.result, staged.result));
    ports.log.event({
      slot: run.slot,
      runId: run.runId,
      event: 'result-adopted',
      detail: {
        issue: run.issue,
        from: staged.record.from,
        effectsDone: doneCount(staged.ledger),
      },
    });
    return true;
  });
}
