import { fakeClock, run } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, MODULES_FILE } from '@better-effect/zf-worktrees';
import { NO_LIMIT, serialLock } from '@better-effect/zf-model';
import type { WorkOrder } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { answerRequests, MAX_INPUT_ROUNDS } from '../src/input-requests.ts';
import type { Answered, InputRequest } from '../src/input-requests.ts';
import { REQUESTS_DONE_FILE } from '../src/requests-done.ts';

const MAIN = 'c'.repeat(40);
const PRIVATE_DIR = '/home/octo/ad/runs-private/run';
const DONE = `${PRIVATE_DIR}/${REQUESTS_DONE_FILE}`;
const TEST: InputRequest = { kind: 'run-target', project: 'kernel', target: 'test' };
const LINT: InputRequest = { kind: 'run-target', project: 'kernel', target: 'lint' };
const RUN_TEST = 'pnpm nx run kernel:test --output-style=static';
const RUN_LINT = 'pnpm nx run kernel:lint --output-style=static';

async function forgedText(round: number, gathered: unknown): Promise<string> {
  const files = memoryFolder();
  await answered(files, 0, [TEST, LINT], { abortAt: RUN_LINT });
  const real: unknown = JSON.parse(files.texts.get(DONE) ?? '');
  if (!isRecord(real) || !isArray(real['done'])) return '';
  const done = real['done'].map((entry) => (isRecord(entry) ? { ...entry, gathered } : entry));
  return JSON.stringify({ ...real, round, done });
}

interface World {
  readonly limits?: { readonly inputRounds: number; readonly gateRounds: number };
  readonly marks?: readonly string[];
  readonly repeated?: boolean;
  readonly abortAt?: string;
  readonly git?: FakeGit;
  readonly worktree?: WorkOrder['worktree'];
}

interface Round {
  readonly marks: readonly string[];
  readonly repeated: boolean;
  readonly out: Answered;
  readonly runs: readonly string[];
  readonly recorded: readonly number[];
}

async function answered(
  files: MemoryFolder,
  rounds: number,
  requests: readonly InputRequest[],
  world: World = {},
): Promise<Round> {
  const { abortAt, git, worktree = null, limits, marks = [], repeated = false } = world;
  let kept = { marks, repeated };
  const stop = stopper();
  const exec = scriptedExec(
    {},
    {
      stdout: { 'pnpm nx show projects': 'kernel\n' },
      onCall: (input) => {
        const { cwd = '', args } = input;
        if (args[0] === 'install') files.texts.set(`${cwd}/${MODULES_FILE}`, 'layout');
        if (args.join(' ') === 'run prepare') files.texts.set(`${cwd}/${HOOK_FILE}`, 'hook');
        if ([input.command, ...args].join(' ') === abortAt) stop.abort();
      },
    },
  );
  const seen: number[] = [];
  const out = await run(
    answerRequests(
      {
        tracker: fakeTracker(
          { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [] },
          fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
        ),
        git: git ?? fakeGit({ head: MAIN, remote: { 'origin/main': MAIN } }),
        exec,
        files,
        lock: serialLock(),
        instance: 'inst-a',
        mainClone: '/main',
        worktreesFolder: '.worktrees',
        nxCacheFolder: '.nx/cache',
        builtFiles: [],
        questionQueue: 730,
        markerTexts: MARKER_TEXTS,
        rows: [],
        signal: stop.signal,
        now: () => SAMPLE_TIME,
        privateDir: PRIVATE_DIR,
        ...(limits === undefined ? {} : { limits }),
        record: (patch) => {
          if (patch.rounds !== undefined) seen.push(patch.rounds);
          kept = {
            marks: patch.progressMarks ?? kept.marks,
            repeated: patch.inputRepeated ?? kept.repeated,
          };
          return recorded();
        },
      },
      {
        order: sampleOrder({
          state: 'plan',
          runDir: SAMPLE_RUN_DIR,
          issue: { number: 12, title: 'the item', url: 'https://example.test/12' },
          pull: null,
          worktree,
        }),
        rounds,
        marks,
        repeated,
        pickPosted: true,
        claimed: sampleClaimed({ state: 'plan', issue: 12 }),
      },
      requests,
    ),
  );
  const keys = exec.calls.map((call) => [call.command, ...call.args].join(' '));
  return {
    out: valueOf(out),
    runs: keys.filter((key) => key === RUN_TEST || key === RUN_LINT),
    recorded: seen,
    ...kept,
  };
}

describe('done test requests: unit tests generated from this BDD description: Given a round of requests that a stop cut after the first run, When the round is answered again after the restart, Then the run with a report is not run again and the round keeps its number, and a file with another path, another name or another round is not taken (RSM-48, RSM-60, RSM-61); When the head, the changes or the untracked files of the tree are others, or the tree cannot be read, Then the run runs again (RSM-73), also for a new main under a patched target and for a new text of the patch of the plan (RSM-86); When the round ended with its follow-up, Then the same request of the next round runs again, two equal requests of one round both run and a round with no run saves nothing (RSM-49); When the file of the done requests is broken or cannot be written, Then the requests run as in a new round (RSM-50)', () => {
  it('[RSM-48] the run that has its report is skipped, the cut one runs, and the round is counted once (valid)', async () => {
    const files = memoryFolder();
    const cut = await answered(files, 0, [TEST, LINT], { abortAt: RUN_LINT });
    expect(cut.out.kind).toBe('stopped');
    expect(cut.runs).toStrictEqual([RUN_TEST, RUN_LINT]);
    const again = await answered(files, 1, [TEST, LINT]);
    expect(again.runs).toStrictEqual([RUN_LINT]);
    expect(again.recorded).toStrictEqual([1]);
    expect(again.out).toMatchObject({ kind: 'follow-up', k: 2 });
    const follow = again.out.kind === 'follow-up' ? files.texts.get(again.out.path) : '';
    expect(follow).toContain('r1-1-kernel-test.log');
    expect(follow).toContain('r1-2-kernel-lint.log');
  });

  it('[RSM-49] the same request in the next round runs again (invalid)', async () => {
    const files = memoryFolder();
    await answered(files, 0, [TEST]);
    const next = await answered(files, 1, [TEST]);
    expect(next.runs).toStrictEqual([RUN_TEST]);
    expect(next.recorded).toStrictEqual([2]);
    const twice = await answered(memoryFolder(), 0, [TEST, TEST]);
    expect(twice.runs).toStrictEqual([RUN_TEST, RUN_TEST]);
    const read = memoryFolder();
    await answered(read, 0, [{ kind: 'issue', number: 12 }]);
    expect(read.texts.has(DONE)).toBe(false);
  });

  it('[RSM-60] a kept report with a forged path or name is not written and its request runs; a file in the run folder is not read (invalid)', async () => {
    const outside = '../../other-run/work-order.json';
    const name = 'target-runs/r1-1-kernel-test.log';
    const good = { name, path: `inputs/${name}`, what: 'w', text: 'FORGED' };
    const forged: readonly Readonly<Record<string, unknown>>[] = [
      { files: [{ ...good, path: outside }], failed: [] },
      { files: [{ ...good, name: outside, path: `inputs/${outside}` }], failed: [] },
      { files: [{ ...good, name: 'issue.md', path: 'inputs/issue.md' }], failed: [] },
      { files: [good], failed: [{ asked: 'x', file: outside }] },
    ];
    for (const gathered of forged) {
      const files = memoryFolder({ [DONE]: await forgedText(1, gathered) });
      const round = await answered(files, 1, [TEST]);
      expect(round.runs).toStrictEqual([RUN_TEST]);
      expect(round.recorded).toStrictEqual([1]);
      expect([...files.texts.values()].join('\n')).not.toContain('FORGED');
      expect([...files.texts.keys()].filter((key) => key.includes('other-run'))).toStrictEqual([]);
    }
    const kept = memoryFolder({ [DONE]: await forgedText(1, { files: [good], failed: [] }) });
    expect((await answered(kept, 1, [TEST])).runs).toStrictEqual([]);
    const inRun = memoryFolder({
      [`${SAMPLE_RUN_DIR}/${REQUESTS_DONE_FILE}`]: await forgedText(1, {
        files: [good],
        failed: [],
      }),
    });
    expect((await answered(inRun, 1, [TEST])).runs).toStrictEqual([RUN_TEST]);
  });

  it('[INR-01] with no limit two rounds in a row that ask only for what was answered before end the run, and a round with a new request starts again (valid, invalid)', async () => {
    const none = { inputRounds: NO_LIMIT, gateRounds: NO_LIMIT };
    const issue: InputRequest = { kind: 'issue', number: 404 };
    const other: InputRequest = { kind: 'issue', number: 405 };
    const first = await answered(memoryFolder(), 50, [issue], { limits: none });
    expect(first.out.kind).toBe('follow-up');
    const second = await answered(memoryFolder(), 51, [issue], { limits: none, ...first });
    expect(second.out.kind).toBe('follow-up');
    expect(second.repeated).toBe(true);
    const third = await answered(memoryFolder(), 52, [issue], { limits: none, ...second });
    expect(third.out).toMatchObject({ kind: 'failed', cause: 'input-repeated' });
    const fresh = await answered(memoryFolder(), 52, [issue, other], { limits: none, ...second });
    expect(fresh.out.kind).toBe('follow-up');
    expect(fresh.repeated).toBe(false);
  });

  it('[INR-02] with a limit in the file no request is kept as seen (exceptional)', async () => {
    const round = await answered(memoryFolder(), 0, [TEST]);
    expect(round.marks).toStrictEqual([]);
  });

  it('[RSM-61] a forged round and removed follow-up files do not give more rounds than the limit (invalid)', async () => {
    for (const round of [1, 2, 9]) {
      const files = memoryFolder({ [DONE]: await forgedText(round, { files: [], failed: [] }) });
      const over = await answered(files, MAX_INPUT_ROUNDS, [TEST]);
      expect(over.out).toMatchObject({ kind: 'failed', cause: 'too-many-input-rounds' });
      expect(over.runs).toStrictEqual([]);
    }
    const files = memoryFolder();
    const first = await answered(files, 0, [TEST]);
    if (first.out.kind === 'follow-up') files.texts.delete(first.out.path);
    expect(files.texts.has(DONE)).toBe(false);
    expect((await answered(files, 1, [TEST])).recorded).toStrictEqual([2]);
  });

  it('[RSM-73] a report of another head, of other changes or of a tree that cannot be read is not used, and a report of the same tree is (valid, invalid, exceptional)', async () => {
    const tree = '/main/.worktrees/plan-12';
    const worktree = { path: tree, branch: 'plan-12', detached: false, baseSha: MAIN };
    const base: GitSeed = {
      head: MAIN,
      remote: { 'origin/main': MAIN },
      strayStatuses: [' M a.ts\0?? new/b.ts\0'],
      diffWorking: 'one',
      hashes: { 'new/b.ts': 'b1' },
    };
    const other = 'd'.repeat(40);
    const cases: readonly (readonly [GitSeed, boolean])[] = [
      [base, true],
      [{ ...base, head: other }, false],
      [{ ...base, strayStatuses: [' M a.ts\0'] }, false],
      [{ ...base, diffWorking: 'two' }, false],
      [{ ...base, diffCached: 'staged' }, false],
      [{ ...base, hashes: { 'new/b.ts': 'b2' } }, false],
    ];
    for (const [seed, reused] of cases) {
      const files = memoryFolder();
      await answered(files, 0, [TEST, LINT], { abortAt: RUN_LINT, git: fakeGit(base), worktree });
      const again = await answered(files, 1, [TEST, LINT], { git: fakeGit(seed), worktree });
      expect(again.runs).toStrictEqual(reused ? [RUN_LINT] : [RUN_TEST, RUN_LINT]);
      expect(again.recorded).toStrictEqual([1]);
    }
    const files = memoryFolder();
    const blind = fakeGit(base);
    blind.failNext('strayStatus', 'locked');
    await answered(files, 0, [TEST, LINT], { abortAt: RUN_LINT, git: blind, worktree });
    const after = await answered(files, 1, [TEST, LINT], { git: fakeGit(base), worktree });
    expect(after.runs).toStrictEqual([RUN_TEST, RUN_LINT]);
  });

  it('[RSM-74] with no worktree a new main makes the report of the scratch tree old (invalid)', async () => {
    const files = memoryFolder();
    await answered(files, 0, [TEST, LINT], { abortAt: RUN_LINT });
    const moved = fakeGit({ head: MAIN, remote: { 'origin/main': 'd'.repeat(40) } });
    expect((await answered(files, 1, [TEST, LINT], { git: moved })).runs).toStrictEqual([
      RUN_TEST,
      RUN_LINT,
    ]);
  });

  it('[RSM-86] with a worktree, a patched target runs again after main moved, and a patch named by its path runs again when the text of that input changed (valid, invalid)', async () => {
    const tree = '/main/.worktrees/plan-12';
    const worktree = { path: tree, branch: 'plan-12', detached: false, baseSha: MAIN };
    const proof = `${SAMPLE_RUN_DIR}/inputs/plan-proof.patch`;
    const named: InputRequest = {
      kind: 'run-target',
      project: 'kernel',
      target: 'test',
      patch: 'inputs/plan-proof.patch',
    };
    const gitAt = (main: string): FakeGit =>
      fakeGit({ head: MAIN, remote: { 'origin/main': main, [main]: main } });
    const rerun = async (text: string, main: string): Promise<readonly string[]> => {
      const files = memoryFolder({ [proof]: 'diff one\n' });
      const cut = { abortAt: RUN_LINT, git: gitAt(MAIN), worktree };
      expect((await answered(files, 0, [named, LINT], cut)).runs).toStrictEqual([
        RUN_TEST,
        RUN_LINT,
      ]);
      files.texts.set(proof, text);
      return (await answered(files, 1, [named, LINT], { git: gitAt(main), worktree })).runs;
    };
    expect(await rerun('diff one\n', MAIN)).toStrictEqual([RUN_LINT]);
    expect(await rerun('diff two\n', MAIN)).toStrictEqual([RUN_TEST, RUN_LINT]);
    expect(await rerun('diff one\n', 'd'.repeat(40))).toStrictEqual([RUN_TEST, RUN_LINT]);
  });

  it('[RSM-50] a broken file or a failed write runs each request and ends the round (exceptional)', async () => {
    const texts = ['broken', '{"round":0,"followUp":2,"done":[]}', '{"round":1,"followUp":2}'];
    for (const text of texts) {
      const files = memoryFolder({ [DONE]: text });
      const round = await answered(files, 0, [TEST]);
      expect(round.runs).toStrictEqual([RUN_TEST]);
      expect(round.out.kind).toBe('follow-up');
    }
    const half = {
      round: 1,
      followUp: 2,
      done: [{ request: `1 ${JSON.stringify(TEST)}`, gathered: {} }],
    };
    const files = memoryFolder({ [DONE]: JSON.stringify(half) });
    expect((await answered(files, 1, [TEST])).runs).toStrictEqual([RUN_TEST]);
    const full = memoryFolder();
    full.failNext('writeText');
    expect((await answered(full, 0, [TEST])).out.kind).toBe('follow-up');
  });
});
