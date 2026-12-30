import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  LINE_PREFIX,
  MAIN_REF,
  parseOptions,
  planBaseCheck,
  PlanBaseError,
  readBase,
  USAGE,
} from '../../../packages/tools/plan-base-check/src/index.ts';
import type { Outcome, PlanSource } from '../../../packages/tools/plan-base-check/src/index.ts';
import { GhRateLimitError } from '../../../ze-factory/support/pick/src/index.ts';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { flagValue, nxRunArgs } from '../../../packages/tools/repo-checks/src/index.ts';

const GUIDE = flagValue(nxRunArgs('packages/tools/plan-base-check'), '--guide');
const GUIDE_ARGS: readonly string[] = ['--guide', GUIDE];

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, args: readonly string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=plan',
      '-c',
      'user.email=plan@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8', stdio: 'pipe' },
  ).trim();
}

function tempFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-base-check-'));
  roots.push(root);
  return root;
}

function publish(root: string): void {
  git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

function repository(): string {
  const root = tempFolder();
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
  publish(root);
  return root;
}

function commit(
  root: string,
  files: Readonly<Record<string, string | null>>,
  subject: string,
): string {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    if (content === null) {
      rmSync(target, { force: true });
    } else {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  }
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '--allow-empty', '-m', subject]);
  publish(root);
  return git(root, ['rev-parse', 'HEAD']);
}

function fakeSource(text: string): PlanSource {
  return () => op('source')(async () => Promise.resolve(text));
}

function failingSource(message = 'cannot read the plan', cause?: unknown): PlanSource {
  return () =>
    op<{ errors: PlanBaseError }>('source')(async (ctx) =>
      Promise.resolve(ctx.fail(new PlanBaseError({ message, cause }))),
    );
}

async function runCheck(args: readonly string[], source: PlanSource): Promise<Outcome> {
  return assertOk(await runOp(planBaseCheck([...GUIDE_ARGS, ...args], source)));
}

function plan(base: string | undefined, body: readonly string[]): string {
  return [...(base === undefined ? [] : [`Base: ${base}`]), '', ...body].join('\n');
}

async function check(root: string, text: string): Promise<Outcome> {
  return runCheck(['--file', 'plan.md', '--cwd', root], fakeSource(text));
}

function short(sha: string): string {
  return sha.slice(0, 8);
}

const FIX_LINE =
  'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.';

describe('plan-base-check', () => {
  it('[PB-01] exits 1 and prints a listed path that changed after the base, with the PR number of its squash commit', async () => {
    const root = repository();
    const base = commit(root, { 'packages/kernel/src/retry.ts': 'v1\n' }, 'feat(kernel): retry');
    commit(root, { 'packages/kernel/src/retry.ts': 'v2\n' }, 'feat(kernel): retry the call (#12)');

    const outcome = await check(root, plan(base, ['- `packages/kernel/src/retry.ts`']));

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} 1 listed file changed on main since the plan base ${short(base)}.`,
      FIX_LINE,
      '  packages/kernel/src/retry.ts (changed in #12)',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-02] exits 0 with one stdout line when no listed file changed after the base', async () => {
    const root = repository();
    const base = commit(root, { 'src/a.ts': 'v1\n' }, 'feat: a');

    const outcome = await check(root, plan(base, ['- `src/a.ts`']));

    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} no listed file changed on main since the plan base ${short(base)}.`,
    ]);
  });

  it('[PB-03] exits 1 and says to add a Base line when the plan has none', async () => {
    const root = repository();
    commit(root, { 'src/a.ts': 'v1\n' }, 'feat: a');

    const outcome = await check(root, plan(undefined, ['- `src/a.ts`']));

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} the plan has no "Base:" line.`,
      'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-04] exits 1 and says to set Base to a sha on origin/main when the sha is unknown', async () => {
    const root = repository();
    commit(root, { 'src/a.ts': 'v1\n' }, 'feat: a');

    const outcome = await check(root, plan('1234abcd', ['- `src/a.ts`']));

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} "Base:" names 1234abcd, which is not a commit on origin/main.`,
      'Fix: set "Base:" to a sha on origin/main, for example the output of: git rev-parse origin/main',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-05] gives the PB-04 message for a commit on a side branch that is not an ancestor of origin/main', async () => {
    const root = repository();
    commit(root, { 'src/a.ts': 'v1\n' }, 'feat: a');
    git(root, ['checkout', '-q', '-b', 'side']);
    const sideSha = commit(root, { 'src/side.ts': 'side\n' }, 'feat: side work');
    git(root, ['checkout', '-q', 'main']);
    commit(root, { 'src/main.ts': 'main\n' }, 'feat: main work');

    const outcome = await check(root, plan(sideSha, ['- `src/a.ts`']));

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} "Base:" names ${sideSha}, which is not a commit on origin/main.`,
      'Fix: set "Base:" to a sha on origin/main, for example the output of: git rev-parse origin/main',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-06] ignores a changed file that the plan does not list, and a listed file that is in neither tree', async () => {
    const root = repository();
    const base = commit(root, { 'src/a.ts': 'v1\n' }, 'feat: a');
    commit(root, { 'src/unlisted.ts': 'v1\n' }, 'feat: unlisted');

    const outcome = await check(root, plan(base, ['- `src/a.ts`', '- `src/missing-new.ts`']));

    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} no listed file changed on main since the plan base ${short(base)}.`,
    ]);
  });

  it('[PB-07] counts a code span and a heading with a line suffix, and not a path that only appears in prose', async () => {
    const root = repository();
    const base = commit(
      root,
      { 'a.ts': 'v1\n', 'b.ts': 'v1\n', 'c.ts': 'v1\n', 'dir/d.ts': 'v1\n' },
      'feat: four',
    );
    commit(
      root,
      { 'a.ts': 'v2\n', 'b.ts': 'v2\n', 'c.ts': 'v2\n', 'dir/d.ts': 'v2\n' },
      'feat: touch four files',
    );

    const outcome = await check(
      root,
      plan(base, [
        'The change touches a.ts in prose only.',
        'Lists `b.ts` in a code span.',
        '### c.ts:12',
        'A folder named `dir` is not a path.',
      ]),
    );

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} 2 listed files changed on main since the plan base ${short(base)}.`,
      FIX_LINE,
      '  b.ts',
      '  c.ts',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-08] counts a deleted file and the old name of a renamed file as changed', async () => {
    const root = repository();
    const base = commit(root, { 'gone.ts': 'v1\n', 'old.ts': 'v1\n' }, 'feat: two files');
    commit(root, { 'gone.ts': null, 'old.ts': null, 'new.ts': 'v1\n' }, 'refactor: move files');

    const outcome = await check(root, plan(base, ['- `gone.ts`', '- `old.ts`']));

    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} 2 listed files changed on main since the plan base ${short(base)}.`,
      FIX_LINE,
      '  gone.ts (gone from main)',
      '  old.ts (gone from main)',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PB-09] reads the first valid Base sha in plain, bold, list, backtick and short forms, and gives undefined for an invalid one', () => {
    expect(readBase('Base: 0123456789abcdef0123456789abcdef01234567')).toBe(
      '0123456789abcdef0123456789abcdef01234567',
    );
    expect(readBase('**Base:** 0123456')).toBe('0123456');
    expect(readBase('- Base: `abcdef0`')).toBe('abcdef0');
    expect(readBase('* **Base:** 1234567\nBase: 89abcdef')).toBe('1234567');
    expect(readBase('Base: zzzzzzz')).toBeUndefined();
    expect(readBase('The base is 1234567 in prose.')).toBeUndefined();
  });

  it('[PB-10] says "1 listed file changed" for one file and "3 listed files changed" for three', async () => {
    const root = repository();
    const base = commit(root, { 'a.ts': 'v1\n', 'b.ts': 'v1\n', 'c.ts': 'v1\n' }, 'feat: three');
    commit(root, { 'a.ts': 'v2\n' }, 'feat: one');
    const one = await check(root, plan(base, ['- `a.ts`', '- `b.ts`', '- `c.ts`']));

    commit(root, { 'b.ts': 'v2\n', 'c.ts': 'v2\n' }, 'feat: two more');
    const three = await check(root, plan(base, ['- `a.ts`', '- `b.ts`', '- `c.ts`']));

    expect(one.lines[0]).toBe(
      `${LINE_PREFIX} 1 listed file changed on main since the plan base ${short(base)}.`,
    );
    expect(three.lines[0]).toBe(
      `${LINE_PREFIX} 3 listed files changed on main since the plan base ${short(base)}.`,
    );
  });

  it('[PB-11] exits 2 with the usage line, and never reads the plan, for wrong or missing options', async () => {
    expect(await runCheck([], failingSource())).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
    expect(await runCheck(['--file', 'plan.md', '--issue', '5'], failingSource())).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    expect(await runCheck(['--file', 'plan.md', '--bogus'], failingSource())).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    expect(await runCheck(['--issue'], failingSource())).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    expect(parseOptions(['--issue'])).toBeUndefined();
    expect(parseOptions(['--file', 'plan.md'])).toBeUndefined();
    expect(parseOptions([...GUIDE_ARGS, '--file', 'plan.md'])).toMatchObject({ guide: GUIDE });
  });

  it('[PB-12] exits 1 with one message that names the cause, for a failing source, a folder that is not a repository, or no origin/main', async () => {
    expect(MAIN_REF).toBe('origin/main');

    const root = repository();
    const failed = await runCheck(['--file', 'plan.md', '--cwd', root], failingSource());
    expect(failed.code).toBe(EXIT_FAILURE);
    expect(failed.lines).toHaveLength(1);
    expect(failed.lines.join('\n')).toContain('cannot read the plan');

    const notRepository = await runCheck(
      ['--file', 'plan.md', '--cwd', tempFolder()],
      fakeSource(plan('abcdef1', [])),
    );
    expect(notRepository.code).toBe(EXIT_FAILURE);
    expect(notRepository.lines).toHaveLength(1);
    expect(notRepository.lines.join('\n')).toContain('not a git repository');

    const unpublished = tempFolder();
    git(unpublished, ['init', '-q', '-b', 'main']);
    git(unpublished, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
    const sha = git(unpublished, ['rev-parse', 'HEAD']);
    const noMain = await runCheck(
      ['--file', 'plan.md', '--cwd', unpublished],
      fakeSource(plan(sha, ['- `a.ts`'])),
    );
    expect(noMain.code).toBe(EXIT_FAILURE);
    expect(noMain.lines).toHaveLength(1);
    expect(noMain.lines.join('\n')).toContain('origin/main');
  });

  it('[PB-13] prints the PR number of the newest commit that changed the path, and the bare path when the subject has no (#n)', async () => {
    const root = repository();
    const base = commit(root, { 'a.ts': 'v1\n' }, 'feat: first');
    commit(root, { 'a.ts': 'v2\n' }, 'fix: older change (#7)');
    commit(root, { 'a.ts': 'v3\n' }, 'feat: newest change (#9)');

    const withPr = await check(root, plan(base, ['- `a.ts`']));
    expect(withPr.lines).toContain('  a.ts (changed in #9)');

    const plainRoot = repository();
    const plainBase = commit(plainRoot, { 'a.ts': 'v1\n' }, 'feat: first');
    commit(plainRoot, { 'a.ts': 'v2\n' }, 'feat: plain change');

    const withoutPr = await check(plainRoot, plan(plainBase, ['- `a.ts`']));
    expect(withoutPr.lines).toContain('  a.ts');
    expect(withoutPr.lines.join('\n')).not.toContain('(changed in');
  });

  it('[PB-14] prints one line and exits 1 when the issue body cannot be read after a rate limit', async () => {
    const limited = new GhRateLimitError({
      message: 'gh issue view 7: HTTP 403: API rate limit exceeded',
      transient: true,
    });
    const source = failingSource(`cannot read issue 7: ${limited.message}`, limited);

    const outcome = await runCheck(['--issue', '7', '--cwd', repository()], source);

    expect(outcome).toStrictEqual({
      code: EXIT_FAILURE,
      lines: [
        `${LINE_PREFIX} cannot read issue 7: gh issue view 7: HTTP 403: API rate limit exceeded.`,
      ],
    });
  });
});
