import { Buffer } from 'node:buffer';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GeneratorRun } from '@better-effect/zf-model';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { isOutput } from './generate-memory.ts';

const MAIN_REF = 'origin/main';
const MAIN_RANGE = `HEAD...${MAIN_REF}`;

export interface HeldRuns {
  readonly runs: readonly GeneratorRun[];
  readonly notes: readonly string[];
}

const NEXT_RUN =
  'After the next run merged main, the first `change` writes the file again. When a gate needs the new file now, send no more change: end with the outcome `failed`, the reason `stopped` and the cause `environment: the conflict with main is cleared, the next run merges main`.';
const IN_RUN =
  'The director merges main in this run when the conflict is gone. It runs the generators again after that merge and commits the files that they write.';

function decodedGitPath(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  const bytes: number[] = [];
  const quoted = path.slice(1, -1);
  for (let at = 0; at < quoted.length; at += 1) {
    const char = String.fromCodePoint(quoted.codePointAt(at) ?? 0);
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      at += char.length - 1;
      continue;
    }
    const next = quoted[at + 1] ?? '';
    const escaped: Readonly<Record<string, number>> = {
      a: 7,
      b: 8,
      t: 9,
      n: 10,
      v: 11,
      f: 12,
      r: 13,
      '"': 34,
      '\\': 92,
    };
    const value = escaped[next];
    if (value !== undefined) {
      bytes.push(value);
      at += 1;
      continue;
    }
    const octal = /^[0-7]{1,3}/u.exec(quoted.slice(at + 1, at + 4))?.[0];
    if (octal !== undefined) {
      bytes.push(Number.parseInt(octal, 8));
      at += octal.length;
      continue;
    }
    bytes.push(...Buffer.from(next, 'utf8'));
    at += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}

export function gitPathsOf(names: string): readonly string[] {
  return names
    .split('\n')
    .filter((name) => name !== '')
    .map(decodedGitPath);
}

function noteOf(run: GeneratorRun, file: string, inRun: boolean): string {
  return `The director did not run \`${run.command.join(' ')}\`: ${file} holds the text of main, and your branch has not merged that change of main yet. A run now writes the text of your branch and brings the conflict back. ${inRun ? IN_RUN : NEXT_RUN}`;
}

function changedOnMain(a: ActInput, path: string): Op<ReadonlySet<string>> {
  return op('changed-on-main')(async (inner) => {
    const found = await inner.use(attempt(a.d.git.diff(path, MAIN_RANGE, true)));
    return new Set(found.kind === 'ok' ? gitPathsOf(found.value) : []);
  });
}

function holdsMainText(a: ActInput, path: string, file: string): Op<boolean> {
  return op('holds-main-text')(async (inner) => {
    const main = await inner.use(attempt(a.d.git.showFile(MAIN_REF, file)));
    const own = await inner.use(attempt(a.d.readText(`${path}/${file}`)));
    return (
      main.kind === 'ok' &&
      own.kind === 'ok' &&
      main.value !== undefined &&
      main.value === own.value
    );
  });
}

function heldOutput(
  a: ActInput,
  input: {
    readonly path: string;
    readonly writes: string;
    readonly changed: ReadonlySet<string>;
  },
): Op<string | undefined> {
  return op('held-output')(async (inner) => {
    const { path, writes, changed } = input;
    for (const file of changed) {
      if (isOutput(writes, file) && (await inner.use(holdsMainText(a, path, file)))) return file;
    }
    return undefined;
  });
}

export function runsWithoutMainText(
  a: ActInput,
  held: Held,
  input: { readonly path: string; readonly runs: readonly GeneratorRun[] },
): Op<HeldRuns> {
  return op('runs-without-main-text')(async (inner) => {
    const { path, runs } = input;
    if (a.d.faults?.keepMainOutputs !== true || runs.length === 0) return { runs, notes: [] };
    const changed = await inner.use(changedOnMain(a, path));
    const kept: GeneratorRun[] = [];
    const notes: string[] = [];
    for (const run of runs) {
      const file = await inner.use(heldOutput(a, { path, writes: run.writes, changed }));
      if (file !== undefined) {
        notes.push(noteOf(run, file, a.d.faults.mergeMainInRun === true));
        a.d.log.event({
          slot: held.slot.slot,
          runId: held.run.runId,
          event: 'generate-held',
          detail: { command: run.command.join(' '), file },
        });
      } else {
        kept.push(run);
      }
    }
    return { runs: kept, notes };
  });
}
