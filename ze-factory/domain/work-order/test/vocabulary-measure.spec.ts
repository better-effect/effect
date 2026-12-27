import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, scriptedExec, stopper } from '@better-effect/zf-testkit';
import type { ScratchContext } from '../src/scratch-request.ts';
import {
  oldNamesIn,
  VOCABULARY_ARGS,
  VOCABULARY_DUTY,
  vocabularyMeasure,
} from '../src/vocabulary-measure.ts';

const KEY = `pnpm ${VOCABULARY_ARGS.join(' ')}`;
const PLAN = '## How\n### src/a.ts\n### docs/b.md\n';
const FOUND = 'warning: src/a.ts:3: vocabulary old: use new (D-1)';
const PAGE = 'docs/b.md:9: vocabulary old: use new (D-1)';
const OTHER = 'warning: src/c.ts:3: vocabulary old: use new (D-1)';
const SUMMARY = 'vocabulary: 1 warnings in untouched files, 0 errors';
const ROOM = { cwd: '/room', prepared: true };

interface Seed {
  readonly stdout?: string;
  readonly isOff?: boolean;
  readonly place?: { readonly cwd: string | undefined; readonly prepared: boolean };
  readonly plan?: string;
  readonly errors?: Readonly<Record<string, readonly ExecError['reason'][]>>;
}

async function measured(seed: Seed) {
  const exec = scriptedExec(
    {},
    { stdout: { [KEY]: seed.stdout ?? '' }, errors: seed.errors ?? {} },
  );
  const context: ScratchContext = {
    git: fakeGit(),
    exec,
    files: memoryFolder(),
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: stopper().signal,
    ...(seed.isOff === true ? {} : { planVocabulary: true }),
  };
  const out = await run(vocabularyMeasure(context, seed.place ?? ROOM, seed.plan ?? PLAN));
  return { ...valueOf(out), runs: exec.calls.length };
}

describe('old names in the files of a plan: unit tests generated from this BDD description: Given a plan with file headings and a prepared room, When the vocabulary check runs, Then the findings of the files of the plan are an input with the duty (VCM-01), a finding of another file is left out and no finding gives no duty (VCM-02), the key off gives nothing and runs nothing (VCM-03), and a plan with no file, a room that is not prepared, a failed command and an output with no summary say why (VCM-04)', () => {
  it('[VCM-01] the findings of a source file and a page of the plan are in the file, with the duty (valid)', async () => {
    const out = await measured({ stdout: [OTHER, FOUND, PAGE, SUMMARY].join('\n') });
    const [file] = out.files;
    expect(file?.name).toBe('vocabulary.txt');
    expect(file?.text).toContain(`${VOCABULARY_DUTY}\n\n${FOUND}\n${PAGE}\n`);
    expect(file?.text).not.toContain('src/c.ts');
    expect(out.rows).toStrictEqual(['- `inputs/vocabulary.txt`: ran, exit code 0, 2 old names']);
  });

  it('[VCM-02] only findings of other files give no duty (invalid)', async () => {
    const out = await measured({ stdout: `${OTHER}\n${SUMMARY}` });
    expect(out.files[0]?.text).toContain('No file of the plan holds an old name.');
    expect(out.files[0]?.text).not.toContain(VOCABULARY_DUTY);
    expect(oldNamesIn('src/a.ts: other', ['src/a.ts'])).toStrictEqual([]);
  });

  it('[VCM-03] the key off gives no file and runs no command (invalid)', async () => {
    expect(await measured({ isOff: true })).toStrictEqual({ files: [], rows: [], runs: 0 });
  });

  it('[VCM-04] no file, no prepared room, a failed command and an output with no summary say why (exceptional)', async () => {
    const none = await measured({ plan: 'no plan' });
    expect(none.files[0]?.text).toContain('names no file');
    const bare = await measured({ place: { cwd: '/room', prepared: false } });
    expect(bare.files[0]?.text).toContain('not installed and not built');
    const away = await measured({ place: { cwd: undefined, prepared: true } });
    expect([none.runs, bare.runs, away.runs]).toStrictEqual([0, 0, 0]);
    const broken = await measured({ errors: { [KEY]: ['timeout'] } });
    expect(broken.files[0]?.text).toContain('not run: ');
    const crashed = await measured({ stdout: 'a stack trace' });
    expect(crashed.files[0]?.text).toContain('no summary line');
    expect(crashed.files[0]?.text).toContain('a stack trace');
  });
});
