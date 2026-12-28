import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { homeOf, instanceIDOf, RUN_FILES, runFolderOf } from '@better-effect/zf-model';
import { instanceHomeOf } from '@better-effect/zf-director';
import { endedText } from '@better-effect/zf-worktrees';
import {
  fakeGit,
  sampleConfig,
  sampleFlags,
  samplePull,
  SAMPLE_MAIN_CLONE,
  sampleState,
} from '@better-effect/zf-testkit';
import { parseFlags } from '../src/cli.ts';
import type { ContributeEnd } from '../src/cli-types.ts';
import { cleanupLine } from '../src/cleanup-mode.ts';
import { CONFIG_FILE, filesOf, started, USER_HOME, WITH_CONFIG } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const ROOT = `${SAMPLE_MAIN_CLONE}/.worktrees`;
const CLEAN = `${ROOT}/red-12`;
const DIRTY = `${ROOT}/red-13`;
const NO_MARK = `${ROOT}/red-14`;
const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const HEAD = 'a'.repeat(40);
const INSTANCE = instanceIDOf(instanceHomeOf(homeOf({}, USER_HOME)));

async function finished<A>(operation: Op<A, unknown>): Promise<A> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function endOf(found: Started): ContributeEnd {
  return found.result.kind === 'ok'
    ? found.result.value
    : unreachable(`expected an end, got ${found.result.kind}`);
}

const MAIN_SHA = 'b'.repeat(40);
const MERGED_TIME = '2026-12-20T10:00:00Z';

function mergedGitOf(): ReturnType<typeof fakeGit> {
  return fakeGit({
    commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
    worktrees: [
      { path: SAMPLE_MAIN_CLONE, head: MAIN_SHA, branch: 'main' },
      { path: CLEAN, head: HEAD, branch: 'issue-12' },
    ],
    marks: { [CLEAN]: RUN },
    instances: { [CLEAN]: INSTANCE },
    remote: { 'origin/main': MAIN_SHA },
    mergeBases: { [`${CLEAN}|${MAIN_SHA}`]: 'c'.repeat(40) },
    ranges: { [`${CLEAN} origin/main..HEAD`]: 2 },
  });
}

const MERGED_WORLD = Object.freeze({
  pulls: [
    samplePull(9, {
      branch: 'issue-12',
      state: 'merged',
      closedAt: MERGED_TIME,
      mergedAt: MERGED_TIME,
    }),
  ],
});

function gitOf(): ReturnType<typeof fakeGit> {
  const paths = [CLEAN, DIRTY, NO_MARK];
  return fakeGit({
    commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
    worktrees: [
      { path: SAMPLE_MAIN_CLONE, head: HEAD, branch: 'main' },
      ...paths.map((path) => ({ path, head: HEAD, branch: 'issue-1' })),
    ],
    marks: { [CLEAN]: RUN, [DIRTY]: RUN },
    instances: { [CLEAN]: INSTANCE, [DIRTY]: INSTANCE, [NO_MARK]: INSTANCE },
    statuses: { [DIRTY]: ['?? work.txt'] },
    ranges: Object.fromEntries(paths.map((path) => [`${path} origin/main..HEAD`, 0])),
  });
}

async function cleanupRunOf(
  args: readonly string[],
  git: ReturnType<typeof fakeGit>,
  holder = false,
  over: Pick<NonNullable<Parameters<typeof started>[2]>, 'world'> & {
    readonly texts?: Readonly<Record<string, string>>;
    readonly ended?: readonly string[];
  } = {},
): Promise<Started> {
  const files = filesOf(over.texts);
  await finished(files.state.write(sampleState({ slots: [] })));
  for (const each of [RUN, ...(over.ended ?? [])]) {
    const folder = runFolderOf(`${SAMPLE_MAIN_CLONE}/.git`, sampleConfig().scratchFolder, each);
    const text = endedText(each, '2026-12-21T11:00:00Z');
    await finished(files.runs.write(folder, RUN_FILES.ended, text));
  }
  if (holder) await finished(files.state.lock());
  return started([...WITH_CONFIG, ...args], [], {
    files,
    git: () => git,
    ...(over.world === undefined ? {} : { world: over.world }),
  });
}

function removals(git: ReturnType<typeof fakeGit>): readonly unknown[] {
  return git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

describe('cleanup flag: unit tests generated from this BDD description: Given pnpm contribute with --cleanup and with --cleanup --apply, When it parses the flags and runs the cleanup alone, Then --cleanup lists what the cleanup would remove and what it keeps with the reason and removes nothing, --apply removes only the owned, ended, clean and pushed worktrees with a plain remove, --apply refuses to run beside a running director, --apply alone and --cleanup with another mode or a run flag are usage errors, and a missing state file is a refusal that changes nothing (ADCF-01 to ADCF-07), and a worktree with merged work is listed with its proof, unless the config key cleanup.removeMerged is off (ADCF-08, ADCF-09)', () => {
  it('[ADCF-01] --cleanup and --cleanup --apply parse into Flags (valid)', () => {
    expect(parseFlags(['--cleanup'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ cleanup: true }),
    });
    expect(parseFlags(['--cleanup', '--apply', '--config', 'c.json'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ cleanup: true, apply: true, config: 'c.json' }),
    });
  });

  it('[ADCF-02] --apply alone, --cleanup with another mode and --cleanup with a run flag are usage errors (invalid)', () => {
    expect(parseFlags(['--apply']).kind).toBe('failure');
    expect(parseFlags(['--cleanup', '--report']).kind).toBe('failure');
    expect(parseFlags(['--cleanup', '--stop']).kind).toBe('failure');
    const parsed = parseFlags(['--cleanup', '--dry-run']);
    expect(parsed.kind === 'failure' ? parsed.error.message : '').toBe(
      '--cleanup takes no run flag: --dry-run',
    );
  });

  it('[ADCF-03] --cleanup says it would remove the clean worktree, keeps the dirty one and the one with no mark with the reason, removes nothing and writes nothing (valid)', async () => {
    const git = gitOf();
    const found = await cleanupRunOf(['--cleanup'], git);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    const text = found.prompter.said.join('\n');
    expect(text).toContain(`would remove\t${CLEAN}`);
    expect(text).toContain(`kept-dirty\t${DIRTY}`);
    expect(text).toContain(`kept-not-owned\t${NO_MARK}\tit has no run mark`);
    expect(text).toContain('nothing was removed');
    expect(removals(git)).toStrictEqual([]);
    expect(found.commands).toStrictEqual([]);
  });

  it('[ADCF-04] --cleanup --apply removes only the clean owned worktree, with a plain remove (valid)', async () => {
    const git = gitOf();
    const found = await cleanupRunOf(['--cleanup', '--apply'], git);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 0 });
    expect(removals(git)).toStrictEqual([[CLEAN, false]]);
    expect(found.prompter.said.join('\n')).toContain(`removed\t${CLEAN}`);
  });

  it('[ADCF-05] --cleanup --apply refuses while a director holds the home, and removes nothing (invalid)', async () => {
    const git = gitOf();
    const found = await cleanupRunOf(['--cleanup', '--apply'], git, true);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 1 });
    expect(found.prompter.said.join('\n')).toContain('Stop it before --apply');
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCF-06] --cleanup with no state file of the home refuses and touches nothing (exceptional)', async () => {
    const git = gitOf();
    const found = await started([...WITH_CONFIG, '--cleanup'], [], {
      files: filesOf(),
      git: () => git,
    });
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 1 });
    expect(git.calls.map((call) => call.method)).not.toContain('worktrees');
  });

  it('[ADCF-08] --cleanup lists a worktree with merged work with the proof that it used, asks the tracker with the login of the state, and removes nothing (valid)', async () => {
    const git = mergedGitOf();
    const found = await cleanupRunOf(['--cleanup'], git, false, { world: MERGED_WORLD });
    expect(found.prompter.said.join('\n')).toMatch(
      new RegExp(`would remove\t${CLEAN}\t.*pull request #9 is merged`, 'u'),
    );
    expect(found.trusted.at(-1)).toContain(sampleState({}).login);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCF-09] with cleanup.removeMerged off the same worktree is kept as unpushed and no tracker is made (invalid)', async () => {
    const git = mergedGitOf();
    const config = JSON.stringify({ ...sampleConfig(), cleanup: { removeMerged: false } });
    const found = await cleanupRunOf(['--cleanup', '--apply'], git, false, {
      world: MERGED_WORLD,
      texts: { [CONFIG_FILE]: config },
    });
    expect(found.prompter.said.join('\n')).toContain(`kept-unpushed\t${CLEAN}`);
    expect(found.trusted).toStrictEqual([]);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCF-07] a git error while the cleanup lists the worktrees is reported and nothing is removed (exceptional)', async () => {
    const git = gitOf();
    git.failNext('worktrees', 'fatal: no list');
    const found = await cleanupRunOf(['--cleanup', '--apply'], git);
    expect(endOf(found)).toStrictEqual({ kind: 'done', code: 1 });
    expect(found.prompter.said.join('\n')).toContain('could not read the worktrees');
    expect(removals(git)).toStrictEqual([]);
    expect(cleanupLine({ path: 'p', name: 'p', outcome: 'removed', why: 'w' }, false)).toBe(
      'would remove\tp\tw',
    );
  });

  it('[ADCF-5271-1] --cleanup says that it would remove the empty worktree of a quiet earlier machine name (valid)', async () => {
    const earlier = 'octo/old-mac/w-1@20261201T100000Z';
    const git = fakeGit({
      commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
      worktrees: [{ path: CLEAN, head: HEAD, branch: 'issue-1' }],
      marks: { [CLEAN]: earlier },
      instances: { [CLEAN]: 'inst-old' },
      ranges: { [`${CLEAN} origin/main..HEAD`]: 0 },
    });
    const found = await cleanupRunOf(['--cleanup'], git, false, { ended: [earlier] });
    expect(found.prompter.said.join('\n')).toContain(`would remove\t${CLEAN}`);
    expect(removals(git)).toStrictEqual([]);
  });

  it('[ADCF-5271-2] [regression] a name with a run one day before the clock keeps its worktree, with --cleanup and with --cleanup --apply (invalid)', async () => {
    const earlier = 'octo/old-mac/w-1@20261201T100000Z';
    const recent = 'octo/old-mac/w-2@20261217T100000Z';
    for (const args of [['--cleanup'], ['--cleanup', '--apply']]) {
      const git = fakeGit({
        commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
        worktrees: [{ path: CLEAN, head: HEAD, branch: 'issue-1' }],
        marks: { [CLEAN]: earlier },
        instances: { [CLEAN]: 'inst-old' },
        ranges: { [`${CLEAN} origin/main..HEAD`]: 0 },
      });
      const found = await cleanupRunOf(args, git, false, { ended: [earlier, recent] });
      expect(found.prompter.said.join('\n')).toContain(`kept-not-owned\t${CLEAN}`);
      expect(removals(git)).toStrictEqual([]);
    }
  });
});
