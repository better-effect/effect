import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Log, RunFolderPort } from '@better-effect/zf-ports';
import { LEDGER_FILE, ledgerOf } from '@better-effect/zf-state';
import {
  ACCEPTED_FACTS_FILE,
  ACCEPTED_RESULT_FILE,
  ADOPTED_BODIES_FOLDER,
  ADOPTED_FILE,
  ADOPTED_LEDGER_FILE,
  ADOPTED_RESULT_FILE,
  ADOPT_FILE_MAX,
  adoptedOf,
  adoptedText,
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

interface LedgerFacts {
  readonly entries: number;
  readonly done: number;
  readonly open: number;
}

function ledgerFacts(ledger: string): LedgerFacts {
  const entries = ledgerOf(ledger);
  const done = new Set(
    entries.filter((entry) => entry.phase === 'done').map((entry) => entry.index),
  );
  const open = new Set(
    entries
      .filter((entry) => entry.phase === 'intent' && !done.has(entry.index))
      .map((entry) => entry.index),
  );
  return { entries: entries.length, done: done.size, open: open.size };
}

function doneCount(ledger: string): number {
  return ledgerFacts(ledger).done;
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

export const ADOPTION_REFUSED_CAUSE = 'adopted-result-refused';
export const NEEDS_SESSION = 'needs-session';
const CODE_STATES: readonly string[] = Object.freeze(['red', 'green']);

export interface DropRun extends Run {
  readonly state: string;
  readonly released: boolean;
  readonly merging: boolean;
  readonly stale: readonly string[];
}

export type Dropped =
  | { readonly kind: 'not-adopted' }
  | { readonly kind: 'session'; readonly effectsDone: number }
  | { readonly kind: 'end'; readonly cause: string };

function removed(files: RunFolderPort, run: Run, names: readonly string[]): Op<void, StateError> {
  return op<{ errors: StateError }>('adopted-remove')(async (ctx) => {
    for (const name of names) await ctx.use(files.remove(`${run.runDir}/${name}`));
  });
}

export function dropAdopted(ports: AdoptedPorts, run: DropRun): Op<Dropped, StateError> {
  return op<{ errors: StateError }>('adopted-drop')(async (ctx): Promise<Dropped> => {
    const { files } = ports;
    const record = adoptedOf(await ctx.use(textOf(files, run.runDir, ADOPTED_FILE)));
    if (record?.status !== 'confirmed') return { kind: 'not-adopted' };
    const refused: AdoptedRecord = { ...record, status: 'refused', reason: NEEDS_SESSION };
    await ctx.use(files.write(run.runDir, ADOPTED_FILE, adoptedText(refused)));
    ports.log.event({
      slot: run.slot,
      runId: run.runId,
      event: 'result-not-adopted',
      detail: { issue: run.issue, from: record.from, reason: NEEDS_SESSION },
    });
    const ledger = ledgerFacts((await ctx.use(textOf(files, run.runDir, LEDGER_FILE))) ?? '');
    await ctx.use(removed(files, run, [ACCEPTED_FACTS_FILE]));
    const { done } = ledger;
    const unsafe = run.released || run.merging || ledger.open > 0;
    if (unsafe || (done > 0 && CODE_STATES.includes(run.state))) {
      return { kind: 'end', cause: ADOPTION_REFUSED_CAUSE };
    }
    await ctx.use(removed(files, run, [RUN_FILES.result, ...run.stale]));
    if (ledger.entries === 0) {
      await ctx.use(removed(files, run, [LEDGER_FILE, ACCEPTED_RESULT_FILE]));
    }
    return { kind: 'session', effectsDone: done };
  });
}

export function adoptedFromOf(
  files: Pick<RunFolderPort, 'readSafe'>,
  runDir: string,
): Op<string | undefined> {
  return op('adopted-from')(async (ctx) => {
    const read = await ctx.use(attempt(files.readSafe(runDir, ADOPTED_FILE, ADOPT_FILE_MAX)));
    const record =
      read.kind === 'ok' && read.value.kind === 'text' ? adoptedOf(read.value.text) : undefined;
    return record?.status === 'confirmed' ? record.from : undefined;
  });
}
