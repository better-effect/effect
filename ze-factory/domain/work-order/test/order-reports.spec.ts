import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { Marker } from '@better-effect/zf-process-rules';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import {
  GATE_LOG_STATES,
  REPORT_STATES,
  reportedInputs,
  SPEC_REPORT_STATES,
} from '../src/order-reports.ts';
import type { ScratchContext, ScratchTarget } from '../src/scratch-request.ts';
import { FROZEN_DIFF_STATES } from '../src/frozen-diff.ts';

const TREE = '/main/.worktrees/red-review-12';
const SPEC = 'packages/kernel/test/a.spec.ts';
const COMMAND =
  'node /main/node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false test/a.spec.ts';
const PREVIOUS = 'octo/mbp/w-1@20261201T100000Z';
const BASE = SAMPLE_RUN_DIR.slice(0, SAMPLE_RUN_DIR.length - SAMPLE_RUN.length - 1);

function target(state: ScratchTarget['state']): ScratchTarget {
  return {
    slot: 'mbp-worker-1',
    state,
    issue: 12,
    branch: 'issue-12',
    runId: SAMPLE_RUN,
    runDir: SAMPLE_RUN_DIR,
  };
}

const released: Marker = {
  key: 'released',
  firstLine: `RELEASED stage=red worker=w lease-until=none reason=handoff run=${PREVIOUS}`,
  body: '',
  url: 'https://x/1',
  createdAt: '2026-12-01T00:00:00Z',
  id: 1,
  on: 'issue',
  kind: 'comment',
};

function context(files = memoryFolder()): ScratchContext {
  return {
    git: fakeGit({ remote: { 'issue-12': 'c'.repeat(40) }, heads: { [TREE]: 'c'.repeat(40) } }),
    exec: scriptedExec(),
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: stopper().signal,
  };
}

describe('reported inputs of an order: unit tests generated from this BDD description: Given a red review, a code review or a green order, When the director builds its inputs before the session, Then a red review gets its scratch worktree note and the test report with the logs, the gate logs of the RED run the diff of the RED commit and the diff since the last RED round (ADOR-01), a code review and a green order get the gate logs of the last hand-off run or the none index and run no spec (ADOR-02, ADOR-03), a code review also gets the frozen diff of the local clone (ADOR-05), and the states are the three that need reports (ADOR-04)', () => {
  it('[ADOR-01] a red review gets the scratch note, the test report and the log of the spec (valid)', async () => {
    const files = memoryFolder({
      [`${TREE}/${SPEC}`]: 'spec',
      [`${TREE}/packages/kernel/package.json`]: '{}',
      '/main/node_modules/@rstest/core/bin/rstest.js': 'bin',
    });
    const out = valueOf(
      await run(
        reportedInputs(
          {
            ...context(files),
            exec: scriptedExec({}, { stdout: { [COMMAND]: 'output of the run' } }),
          },
          target('red-review'),
          {
            tree: TREE,
            list: [
              {
                name: 'files-changed.txt',
                path: 'inputs/files-changed.txt',
                what: 'w',
                text: `${SPEC}\n`,
              },
            ],
            markers: [],
          },
        ),
      ),
    );
    expect(out.kind).toBe('measured');
    const names = out.kind === 'measured' ? out.refs.map((ref) => ref.name) : [];
    expect(names).toContain('test-report.md');
    expect(names).toContain('test-runs/1-a.spec.ts.log');
    expect(names).toContain('gate-logs/index.md');
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/inputs/red-commit.patch`)).toContain(
      'none: no RED READY marker is on record',
    );
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/inputs/diff-since-last-red.patch`)).toContain(
      'none: this is the first RED round',
    );
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/inputs/test-report.md`)).toContain(SPEC);
  });

  it('[ADOR-02] a code review gets the gate logs of the last hand-off run when its folder is on this machine (valid)', async () => {
    const files = memoryFolder({ [`${BASE}/${PREVIOUS}/logs/gate-1-preflight.log`]: 'fail\n' });
    const out = valueOf(
      await run(
        reportedInputs(context(files), target('code-review'), {
          tree: TREE,
          list: [],
          markers: [released],
        }),
      ),
    );
    const names = out.kind === 'measured' ? out.refs.map((ref) => ref.name) : [];
    expect(names).toStrictEqual([
      'gate-logs/index.md',
      'gate-logs/gate-1-preflight.log',
      'frozen-diff.md',
    ]);
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/inputs/gate-logs/gate-1-preflight.log`)).toBe(
      'fail\n',
    );
  });

  it('[ADOR-03] a green order whose run folder is not here gets the none index and no spec runs (invalid)', async () => {
    const exec = scriptedExec();
    const out = valueOf(
      await run(
        reportedInputs({ ...context(), exec }, target('green'), {
          tree: TREE,
          list: [],
          markers: [released],
        }),
      ),
    );
    expect(out.kind === 'measured' ? out.refs.map((ref) => ref.name) : []).toStrictEqual([
      'gate-logs/index.md',
    ]);
    expect(exec.calls).toHaveLength(0);
  });

  it('[ADOR-05] a code review gets the frozen diff input from the markers, and with no frozen commit it says so with no git read (valid, invalid)', async () => {
    const files = memoryFolder();
    const ctx = context(files);
    valueOf(
      await run(
        reportedInputs(ctx, target('code-review'), { tree: TREE, list: [], markers: [released] }),
      ),
    );
    expect(files.texts.get(`${SAMPLE_RUN_DIR}/inputs/frozen-diff.md`)).toContain(
      'No frozen commit: no `RED READY` marker names a commit.',
    );
    expect(FROZEN_DIFF_STATES).toStrictEqual(['code-review']);
  });

  it('[ADOR-04] the report states are red review, code review and green, each gets the index of the gate logs, and only a red review gets a test report (valid)', async () => {
    const withIndex: string[] = [];
    const withReport: string[] = [];
    for (const state of REPORT_STATES) {
      const facts = { tree: TREE, list: [], markers: [] };
      const out = valueOf(await run(reportedInputs(context(), target(state), facts)));
      const names = out.kind === 'measured' ? out.refs.map((ref) => ref.name) : [];
      if (names.includes('gate-logs/index.md')) withIndex.push(state);
      if (names.includes('test-report.md')) withReport.push(state);
    }
    expect(withIndex).toStrictEqual(REPORT_STATES);
    expect(withReport).toStrictEqual(SPEC_REPORT_STATES);
    expect(SPEC_REPORT_STATES).toStrictEqual(['red-review']);
    expect(GATE_LOG_STATES).toStrictEqual(['code-review', 'green']);
    expect(REPORT_STATES).toStrictEqual(['red-review', 'code-review', 'green']);
  });
});
