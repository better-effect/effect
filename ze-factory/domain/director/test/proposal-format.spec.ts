import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { FORMATTED_AWAY_TEXT } from '../src/proposal-edit.ts';
import { FORMAT_ARGS, FORMAT_BIN } from '../src/proposal-format.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the parser' };
const BIN = `${SAMPLE_MAIN_CLONE}/${FORMAT_BIN}`;
const FORMAT: readonly string[] = ['node', BIN];
const GATES: readonly ExecRule[] = [
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

function isFormat(call: { readonly args: readonly string[] }): boolean {
  return call.args.includes(BIN);
}

interface Bed {
  readonly bench: FinishBench;
  readonly steps: string[];
}

async function bed(
  status: readonly string[],
  options: { readonly format?: ExecRule['output']; readonly leaves?: boolean } = {},
): Promise<Bed> {
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: BASE, status },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    rules: [{ match: FORMAT, ...(options.format ? { output: options.format } : {}) }, ...GATES],
  };
  const base = finishBench(seed);
  await prepareFiles(base, {
    ...seed,
    resultText: JSON.stringify({ ...base.input.result, change: CHANGE }),
  });
  const steps: string[] = [];
  const { git, exec } = base.deps;
  const committed = (): boolean => steps.includes('commit');
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      exec: (call) => {
        if (isFormat(call)) steps.push('format');
        return exec(call);
      },
      git: {
        ...git,
        changedPaths: (cwd) =>
          options.leaves === false && steps.includes('format')
            ? async () => Promise.resolve(ok([]))
            : git.changedPaths(cwd),
        stagePaths: (cwd, paths) => {
          steps.push(`stage ${paths.join(' ')}`);
          return git.stagePaths(cwd, paths);
        },
        commitStaged: (cwd, message) => {
          steps.push('commit');
          return git.commitStaged(cwd, message);
        },
        status: (cwd) => (committed() ? async () => Promise.resolve(ok([])) : git.status(cwd)),
        head: () => async () => Promise.resolve(ok(committed() ? AFTER : BASE)),
      },
    },
  };
  return { bench, steps };
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

function said(bench: FinishBench): string {
  return bench.followUps.map((each) => each.lines.join(' ')).join(' | ');
}

describe('format of the files that the model changed: unit tests generated from this BDD description: Given a change of the worktree of a code run, When the director commits it, Then it formats exactly the changed files in the worktree before it stages them (PFM-01), a name that starts with a dash is a path and no option (PFM-02), a formatter that fails is logged and does not stop the commit (PFM-03), a change that the formatter undid gets a follow-up and no commit (PFM-04), a change that is refused is not formatted (PFM-05), and the format starts no package manager and loads no config that is code (PFM-06)', () => {
  it('[PFM-01] the changed files are formatted in the worktree, then staged, then committed (valid)', async () => {
    const { bench, steps } = await bed([' M src/a.ts', '?? src/b.ts']);
    await runFinish(bench);
    expect(steps).toStrictEqual(['format', 'stage src/a.ts src/b.ts', 'commit']);
    const call = bench.exec.calls.find(isFormat);
    expect(call).toMatchObject({ command: 'node', cwd: WORKTREE });
    expect(call?.args).toStrictEqual([BIN, ...FORMAT_ARGS, './src/a.ts', './src/b.ts']);
    expect(bench.log.events.map((event) => event.event)).not.toContain('format-failed');
  });

  it('[PFM-02] a file name that starts with a dash is given as a path (exceptional)', async () => {
    const { bench } = await bed(['?? --config.ts']);
    await runFinish(bench);
    expect(bench.exec.calls.find(isFormat)?.args.at(-1)).toBe('./--config.ts');
  });

  it('[PFM-03] a formatter that fails is logged with its first lines, and the change is committed and gated (exceptional)', async () => {
    const { bench, steps } = await bed([' M src/a.ts'], {
      format: { code: 2, stderr: 'Expected `}` but found `EOF`' },
    });
    await runFinish(bench);
    expect(steps).toContain('commit');
    const failed = bench.log.events.find((event) => event.event === 'format-failed');
    expect(failed?.detail).toStrictEqual({ files: 1, why: 'Expected `}` but found `EOF`' });
  });

  it('[PFM-04] a change that is gone after the format gets a follow-up, and nothing is staged (invalid)', async () => {
    const { bench, steps } = await bed([' M src/a.ts'], { leaves: false });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(said(bench)).toContain(FORMATTED_AWAY_TEXT);
    expect(steps).toStrictEqual(['format']);
    expect(traceOf(bench)).toBe('');
  });

  it('[PFM-06] the format starts no package manager before the offline steps of the upkeep, and it reads only the JSON config of the root (invalid)', async () => {
    const { bench } = await bed([' M package.json', '?? oxfmt.config.ts']);
    await runFinish(bench);
    const { calls } = bench.exec;
    const format = calls.findIndex(isFormat);
    const manager = calls.findIndex((call) => call.command === 'pnpm');
    expect(format).toBeGreaterThanOrEqual(0);
    expect(manager).toBeGreaterThan(format);
    expect(calls[manager]?.args).toContain('--offline');
    expect(calls[format]?.args.slice(1, 4)).toStrictEqual([
      '--config',
      '.oxfmtrc.json',
      '--disable-nested-config',
    ]);
  });

  it('[PFM-05] a change with a guarded path is refused before the format (invalid)', async () => {
    const { bench, steps } = await bed([' M src/a.ts', '?? .husky/pre-commit']);
    await runFinish(bench);
    expect(said(bench)).toContain('The director commits no file with these paths');
    expect(steps).toStrictEqual([]);
  });
});
