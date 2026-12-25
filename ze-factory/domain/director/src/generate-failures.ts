import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GenerateFailure, StateError } from '@better-effect/zf-model';
import type { Ran } from '@better-effect/zf-ports';
import { endingOf, heldOf, patchRun } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

const KEPT_FAILURES = 6;
const FAULT_LINES = 12;
const LAST_LINES = 8;
const FAULT_CHARS = 1200;
const FAULT_WORDS: Readonly<RegExp> = Object.freeze(
  /\b(?:error|warning|failed|failure|missing|cannot|exception|undocumented)\b|✖|\berr_/iu,
);
const ADVICE: Readonly<RegExp> = Object.freeze(/^warning: /iu);
const HEADLINES: Readonly<RegExp> = Object.freeze(/^(?:NX\b|✔|> |Failed tasks:|- [\w-]+:[\w-]+$)/u);

export const GENERATOR_STUCK = 'generator-stuck: ';

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function faultLines(ran: Ran): string {
  const printed = ran.kind === 'ran' ? `${ran.output.stdout}\n${ran.output.stderr}` : ran.text;
  const lines = printed
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const faults = lines.filter((line) => FAULT_WORDS.test(line) && !HEADLINES.test(line));
  const failing = faults.filter((line) => !ADVICE.test(line));
  const told = failing.length > 0 ? failing : faults;
  const shown = told.length > 0 ? told.slice(0, FAULT_LINES) : lines.slice(-LAST_LINES);
  return shown.join(' | ').slice(0, FAULT_CHARS);
}

function outputDigestOf(why: string): string {
  return digestOf(why.replaceAll(/\b\d+(?:\.\d+)?\s?m?s\b/gu, ''));
}

export interface SourceTree {
  readonly tree: string;
  readonly base: string;
}

export function sourceTreeOf(
  a: ActInput,
  path: string,
  files: readonly string[],
): Op<SourceTree | undefined> {
  return op('generate-source-tree')(async (inner) => {
    const { d } = a;
    const there: string[] = [];
    const gone: string[] = [];
    for (const file of files.toSorted()) {
      const found = await inner.use(d.exists(`${path}/${file}`));
      (found ? there : gone).push(file);
    }
    const hashes = await inner.use(attempt(d.git.hashFiles(path, there)));
    const base = await inner.use(attempt(d.git.mergeBase(path, 'origin/main')));
    if (hashes.kind !== 'ok' || base.kind !== 'ok') return undefined;
    return {
      tree: digestOf(JSON.stringify([there, hashes.value, gone])),
      base: base.value ?? '',
    };
  });
}

export function knownFailure(
  a: ActInput,
  held: Held,
  command: string,
  source: SourceTree | undefined,
): GenerateFailure | undefined {
  const failures = heldOf(a.d, held.slot.slot)?.run.generateFailures ?? [];
  return failures.find((each) => each.command === command && each.tree === source?.tree);
}

export function noteFailure(
  a: ActInput,
  held: Held,
  failure: SourceTree & {
    readonly command: string;
    readonly why: string;
    readonly settled: boolean;
  },
): Op<number, StateError> {
  return op<{ errors: StateError }>('generate-note-failure')(async (inner) => {
    const { command, why, tree, base, settled } = failure;
    const output = outputDigestOf(why);
    const before = knownFailure(a, held, command, failure);
    const count = before?.output === output ? before.count + 1 : 1;
    await inner.use(
      patchRun(a.d, held.slot.slot, (run) => ({
        ...run,
        generateFailures: [
          ...(run.generateFailures ?? []).filter(
            (each) => each.command !== command || each.tree !== tree,
          ),
          { command, tree, base, output, why, count, settled },
        ].slice(-KEPT_FAILURES),
      })),
    );
    return count;
  });
}

export function stuckStep(cause: string): Step {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'blocked',
      releaseReason: 'blocked',
      cause,
      keepWorktree: true,
    }),
  };
}
