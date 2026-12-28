import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_ORDER_SPEED, serialLock } from '@better-effect/zf-model';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import {
  fakeGit,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, ScriptedExec, Stopper } from '@better-effect/zf-testkit';
import type { Marker } from '@better-effect/zf-process-rules';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import type { ScratchContext, ScratchTarget } from '../src/scratch-request.ts';
import { earlierRedSha, specReports, specsOfChanged } from '../src/spec-reports.ts';
import type { SpecFacts, SpecReports } from '../src/spec-reports.ts';

const TREE = '/main/.worktrees/red-review-12';
const SPEC = 'packages/kernel/test/a.spec.ts';
const RED = 'a'.repeat(40);
const LATER = 'b'.repeat(40);
const RSTEST = '/main/node_modules/@rstest/core/bin/rstest.js';
const COMMAND = `node ${RSTEST} run --reporter=md --passWithNoTests=false test/a.spec.ts`;
const TARGET: ScratchTarget = {
  slot: 'mbp-worker-1',
  state: 'red-review',
  issue: 12,
  branch: 'issue-12',
  runId: SAMPLE_RUN,
  runDir: SAMPLE_RUN_DIR,
};
const GRAPH = JSON.stringify({ nodes: { kernel: { data: { root: 'packages/kernel' } } } });
const REPORT = [
  '# Rstest Test Execution Report',
  '',
  '## Summary',
  '```json',
  JSON.stringify({ counts: { tests: 2, failedTests: 1, testFiles: 1, failedFiles: 1 } }),
  '```',
  '',
  '## Failed Tests',
  '- [F1] test/a.spec.ts :: suite > case two',
  '  - type: AssertionError',
  '  - message: expected 1 to be 2',
].join('\n');

function marker(key: string, firstLine: string): Marker {
  return {
    key,
    firstLine,
    body: firstLine,
    url: 'https://x/1',
    createdAt: '2026-12-01T00:00:00Z',
    id: 1,
    on: 'issue',
    kind: 'comment',
  };
}

const READY = (sha: string): Marker =>
  marker('tests-ready', `RED READY round=1 worker=w model=m sha=${sha}`);

interface Bed {
  readonly context: ScratchContext;
  readonly exec: ScriptedExec;
  readonly git: FakeGit;
  readonly files: MemoryFolder;
  readonly controller: Stopper;
}

function bed(seed: {
  readonly log?: readonly string[];
  readonly stdout?: string;
  readonly code?: number;
  readonly noSpec?: boolean;
  readonly abort?: boolean;
  readonly git?: Parameters<typeof fakeGit>[0];
}): Bed {
  const files = memoryFolder({
    ...(seed.noSpec === true ? {} : { [`${TREE}/${SPEC}`]: 'spec' }),
    [`${TREE}/.nx/workspace-data/project-graph.json`]: GRAPH,
    '/main/node_modules/@rstest/core/bin/rstest.js': 'bin',
  });
  const controller = stopper();
  const exec = scriptedExec(
    { [COMMAND]: [seed.code ?? 1] },
    {
      stdout: { [COMMAND]: seed.stdout ?? REPORT },
      onCall: (input) => {
        if (input.args.join(' ') === 'run prepare')
          files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
        if (seed.abort === true) controller.abort();
      },
    },
  );
  const git = fakeGit({
    heads: { [TREE]: LATER },
    logs: { [TREE]: seed.log ?? [] },
    remote: { 'issue-12': LATER, [RED]: RED },
    ...seed.git,
  });
  const context: ScratchContext = {
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: controller.signal,
  };
  return { context, exec, git, files, controller };
}

const BEHIND = { ranges: { '/main origin/issue-12..origin/main': 4 } };

function reportText(out: SpecReports): string {
  return out.kind === 'reports' ? (out.files[0]?.text ?? '') : '';
}

const facts = (more: Partial<SpecFacts> = {}): SpecFacts => ({
  tree: TREE,
  changedText: `${SPEC}\npackages/kernel/src/a.ts\n`,
  markers: [],
  ...more,
});

describe('spec reports of a red review: unit tests generated from this BDD description: Given the changed files of the branch, its commits, its RED READY markers and a fake exec, When the director builds the reports before the session, Then each changed spec file runs once with the rstest md call and is written as a section with command, exit code, counts and each failed case (ADSR-01), a path that is no spec is left out (ADSR-02), an unreadable file list or a branch with no spec says that nothing ran (ADSR-03), a run that cannot start or has no report is written as such and never stops the order (ADSR-04, ADSR-05), a branch with GREEN commits of an earlier round runs again on the earlier RED READY in a scratch worktree and says which commit each section ran on (ADSR-06, ADSR-07), the earlier commit is found by the markers and the log (ADSR-08), a stop ends as stopped (ADSR-09), a branch behind main runs its specs also on the merge with main (ADSR-10), and a merge run that cannot happen is named with its cause and never stops the report (ADSR-11)', () => {
  it('[ADSR-01] a changed spec runs once in its project root with AI_AGENT set and no token, and the report holds the command, the exit code, the counts and the failed case with its full name, type and message (valid)', async () => {
    const b = bed({});
    const out = await run(specReports(b.context, TARGET, facts()));
    const value = valueOf(out);
    expect(value.kind).toBe('reports');
    expect(b.exec.calls).toHaveLength(1);
    const [call] = b.exec.calls;
    expect(call?.cwd).toBe(`${TREE}/packages/kernel`);
    expect(call?.env?.['AI_AGENT']).toBe('agent-director');
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.heavy).toBe(true);
    const files = value.kind === 'reports' ? value.files : [];
    const report = files.find((file) => file.name === 'test-report.md')?.text ?? '';
    expect(report).toContain(`## 1. \`${SPEC}\``);
    expect(report).toContain('- exit code: 1');
    expect(report).toContain('- counts: 2 tests, 1 failed; 1 files, 1 failed');
    expect(report).toContain(
      '- `suite > case two`: error type: AssertionError. Message: expected 1 to be 2',
    );
    expect(report).toContain(`at \`${LATER}\``);
    expect(files.map((file) => file.name)).toContain('test-runs/1-a.spec.ts.log');
  });

  it('[ADSR-10] a branch behind main runs the specs also in a scratch worktree of the merge with main, and a branch that is not behind does not (valid)', async () => {
    const b = bed({ git: BEHIND });
    const text = reportText(valueOf(await run(specReports(b.context, TARGET, facts()))));
    expect(text).toContain('The branch is 4 commits behind `origin/main`.');
    expect(text).toContain('the branch merged with `origin/main`');
    expect(text).not.toContain('That run did not happen');
    expect(b.git.calls.map((call) => call.method)).toContain('mergedCommit');
    const level = bed({});
    const other = reportText(valueOf(await run(specReports(level.context, TARGET, facts()))));
    expect(other).not.toContain('behind `origin/main`');
    expect(level.git.calls.map((call) => call.method)).not.toContain('mergedCommit');
  });

  it('[ADSR-11] a conflict, a count that fails and the switch for no early scratch leave the run on the branch, and the first two are named (invalid, exceptional)', async () => {
    const conflict = bed({
      git: {
        ...BEHIND,
        mergedCommits: { 'origin/issue-12|origin/main': { sha: RED, conflicts: ['src/a.ts'] } },
      },
    });
    const text = reportText(valueOf(await run(specReports(conflict.context, TARGET, facts()))));
    expect(text).toContain('That run did not happen: the merge of main has conflicts in src/a.ts.');
    expect(text).toContain('- exit code: 1');
    const failing = bed({});
    failing.git.failNext('countCommits', 'refused');
    const failed = reportText(valueOf(await run(specReports(failing.context, TARGET, facts()))));
    expect(failed).toContain('git cannot count the commits');
    const off = bed({ git: BEHIND });
    const context = {
      ...off.context,
      orderSpeed: { ...DEFAULT_ORDER_SPEED, upfrontScratch: false },
    };
    const none = reportText(valueOf(await run(specReports(context, TARGET, facts()))));
    expect(none).not.toContain('behind `origin/main`');
  });

  it('[ADSR-02] only spec files of the list run: a source file, a path with .. and an absolute path are left out (invalid)', () => {
    expect(
      specsOfChanged(
        `${SPEC}\npackages/kernel/src/a.ts\n../x/a.spec.ts\n/abs/a.spec.ts\n-x.spec.ts\n`,
      ),
    ).toStrictEqual([SPEC]);
  });

  it('[ADSR-03] an unreadable list and a list with no spec run nothing, and the report says so (invalid)', async () => {
    const none = bed({});
    const first = valueOf(
      await run(specReports(none.context, TARGET, facts({ changedText: 'src/a.ts\n' }))),
    );
    expect(none.exec.calls).toHaveLength(0);
    expect(first.kind === 'reports' ? first.files[0]?.text : '').toContain(
      'The branch changed no spec file, so no spec ran.',
    );
    expect(specsOfChanged('not readable: git failed\n')).toStrictEqual([]);
  });

  it('[ADSR-04] a spec that does not exist in the tree and a main clone with no rstest are written as not run, and the order goes on (exceptional)', async () => {
    const missing = bed({ noSpec: true });
    const out = valueOf(await run(specReports(missing.context, TARGET, facts())));
    expect(missing.exec.calls).toHaveLength(0);
    expect(out.kind === 'reports' ? out.files[0]?.text : '').toContain(
      'note: not run: the spec does not exist there',
    );
    const bare = bed({});
    bare.files.texts.delete('/main/node_modules/@rstest/core/bin/rstest.js');
    const second = valueOf(await run(specReports(bare.context, TARGET, facts())));
    expect(second.kind === 'reports' ? second.files[0]?.text : '').toContain(
      'not run: the main clone has no node_modules/@rstest/core/bin/rstest.js',
    );
  });

  it('[ADSR-05] a run that times out and a run with no report are written into the report as such (exceptional)', async () => {
    const timeout = bed({});
    const slow = scriptedExec({}, { errors: { [COMMAND]: ['timeout'] } });
    const out = valueOf(
      await run(specReports({ ...timeout.context, exec: slow }, TARGET, facts())),
    );
    expect(out.kind === 'reports' ? out.files[0]?.text : '').toContain('not run: fake timeout');
    const empty = bed({ stdout: 'boom\n' });
    const second = valueOf(await run(specReports(empty.context, TARGET, facts())));
    expect(second.kind === 'reports' ? second.files[0]?.text : '').toContain(
      'the run printed no report that the agent-director can read',
    );
  });

  it('[ADSR-06] GREEN commits of an earlier round give a second set of runs in a scratch worktree at the earlier RED READY, each section names its commit (valid)', async () => {
    const b = bed({
      log: [`bbbbbbb feat(x): green (#12)`, `${RED.slice(0, 7)} test(x): red (#12)`],
    });
    const out = valueOf(
      await run(specReports(b.context, TARGET, facts({ markers: [READY(RED), READY(LATER)] }))),
    );
    const report = out.kind === 'reports' ? (out.files[0]?.text ?? '') : '';
    expect(report).toContain('also ran on the tests commit');
    expect(report).toContain(`at \`${LATER}\``);
    expect(report).toContain('the tests commit of the earlier RED READY');
    expect(report).toContain('## 2.');
    const adds = b.git.calls.filter((call) => call.method === 'addWorktree');
    expect(adds).toHaveLength(1);
    expect(JSON.stringify(adds[0]?.args)).toContain(RED);
  });

  it('[ADSR-07] a scratch worktree that cannot be made is named in the head of the report and the own runs stay (exceptional)', async () => {
    const b = bed({
      log: [`bbbbbbb feat(x): green (#12)`, `${RED.slice(0, 7)} test(x): red (#12)`],
    });
    b.git.failNext('revParse', 'bad object');
    const out = valueOf(
      await run(specReports(b.context, TARGET, facts({ markers: [READY(RED)] }))),
    );
    const report = out.kind === 'reports' ? (out.files[0]?.text ?? '') : '';
    expect(report).toContain('That run did not happen');
    expect(report).toContain('## 1.');
  });

  it('[ADSR-08] the earlier commit is the newest RED READY that stands before the oldest GREEN commit; no GREEN commit gives none (valid, invalid)', () => {
    const log = [
      'ccccccc test(x): red again',
      'bbbbbbb fix(x): green',
      `${RED.slice(0, 7)} test(x): red`,
    ];
    const markers = [READY(RED), READY('c'.repeat(40))];
    expect(earlierRedSha(log, markers)).toBe(RED);
    expect(
      earlierRedSha(['ccccccc test(x): red', `${RED.slice(0, 7)} test(x): red`], markers),
    ).toBeUndefined();
    expect(earlierRedSha(log, [marker('verified', 'VERIFIED sha=x')])).toBeUndefined();
    expect(earlierRedSha([], markers)).toBeUndefined();
  });

  it('[ADSR-09] a stop after the first run ends as stopped and writes no report (exceptional)', async () => {
    const b = bed({ abort: true });
    const out = valueOf(await run(specReports(b.context, TARGET, facts())));
    expect(out).toStrictEqual({ kind: 'stopped' });
  });

  it('[ADSR-10] an order with no worktree gets a report that says no spec ran (invalid)', async () => {
    const b = bed({});
    const out = valueOf(await run(specReports(b.context, TARGET, facts({ tree: undefined }))));
    expect(out.kind === 'reports' ? out.files[0]?.text : '').toContain('No worktree: no spec ran.');
  });
});
