import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { DEFAULT_FROZEN_PATHS } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { touchedByMain } from '../src/gate-after-main.ts';
import type { TouchedSpec } from '../src/gate-after-main.ts';
import { MAIN_SHA, WORKTREE, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import { GRAPH, GRAPH_FILE, RSTEST_BIN, rerunRule } from './support/gate-logs.ts';

const FROZEN = 'f'.repeat(40);
const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';
const SOURCE = 'tools/src/a.ts';
const TEXT = "import { a } from '../src/a.ts';\nimport { b } from './support/b.js';\n";

interface Ranges {
  readonly red?: readonly string[];
  readonly main?: readonly string[];
}

function withRanges(git: GitPort, { red = [SPEC], main = [SOURCE] }: Ranges): GitPort {
  return {
    ...git,
    diff: (_cwd, range) => {
      const [from, to] = range.split('...');
      const own = to === FROZEN ? red : [SPEC, SOURCE];
      const names = from === FROZEN ? main : own;
      return async () => Promise.resolve(ok(names.join('\n')));
    },
  };
}

function runOf(outcome: 'pass' | 'fail', ranges: Ranges = {}, on = true): Setup {
  return {
    rules: [rerunRule([INSIDE], outcome)],
    files: { [GRAPH_FILE]: GRAPH },
    git: { files: { [`${FROZEN}:${SPEC}`]: TEXT } },
    input: {
      frozenSha: FROZEN,
      localGates: ['clean-tree', 'has-commits', 'main-merge'],
      testsAfterMain: on,
    },
    tweak: (git) => withRanges(git, ranges),
  };
}

async function touched(ranges: Ranges, text = TEXT): Promise<readonly TouchedSpec[]> {
  const git = withRanges(fakeGit({ files: { [`${FROZEN}:${SPEC}`]: text } }), ranges);
  const ask = { cwd: WORKTREE, frozenSha: FROZEN, main: MAIN_SHA };
  const found = await run(touchedByMain({ git, ...ask, frozenPaths: DEFAULT_FROZEN_PATHS }));
  return found.kind === 'ok' ? found.value : [];
}

function specRuns(made: Awaited<ReturnType<typeof gate>>): number {
  return made.s.exec.calls.filter((call) => call.args[0] === RSTEST_BIN).length;
}

describe('the frozen specs after a merge of main: unit tests generated from this BDD description: Given a GREEN branch that holds main, and a frozen spec of RED, When main changed the spec or a file that the spec imports, Then the spec is listed with its cause (GAM-01), a change of main elsewhere lists nothing (GAM-02), the gate main-merge runs the listed specs, passes with a note when they pass (GAM-03), and names each spec that fails, what main changed and the dispute without a push (GAM-04); When the key is off, or main touched no such file, Then no spec runs (GAM-05); When git cannot give the base, Then it is a fault of the runner (GAM-06)', () => {
  it('[GAM-01] a spec is listed for its own change, for an imported source and for an imported support file (valid)', async () => {
    expect(await touched({ main: [SPEC] })).toStrictEqual([{ spec: SPEC, causes: [SPEC] }]);
    expect(await touched({ main: [SOURCE, 'tools/test/support/b.ts'] })).toStrictEqual([
      { spec: SPEC, causes: [SOURCE, 'tools/test/support/b.ts'] },
    ]);
  });

  it('[GAM-02] nothing is listed when main changed another file, when RED has no spec, or when main did not move (invalid)', async () => {
    expect(await touched({ main: ['tools/src/other.ts'] })).toStrictEqual([]);
    expect(await touched({ red: [SOURCE] })).toStrictEqual([]);
    expect(await touched({ main: [] })).toStrictEqual([]);
    expect(await touched({}, '')).toStrictEqual([]);
  });

  it('[GAM-03] the listed specs run, and a pass goes on with a note (valid)', async () => {
    const made = await gate(runOf('pass'));
    expect(made.result.kind).toBe('pass');
    expect(JSON.stringify(made.result)).toContain(`${SPEC} (main changed ${SOURCE})`);
    expect(specRuns(made)).toBeGreaterThan(0);
  });

  it('[GAM-04] a listed spec that fails is a follow-up with the spec, the change of main and the dispute (invalid)', async () => {
    const { result } = await gate(runOf('fail'));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'main-merge' });
    expect(whyOf(result)).toContain(`They fail now: ${SPEC} (main changed ${SOURCE}).`);
    expect(whyOf(result)).toContain('without the effect `push`');
  });

  it('[GAM-05] with the key off, or with no such change of main, no spec runs (valid)', async () => {
    for (const setup of [runOf('fail', {}, false), runOf('fail', { main: ['x.ts'] })]) {
      const made = await gate(setup);
      expect(made.result.kind).toBe('pass');
      expect(specRuns(made)).toBe(0);
    }
  });

  it('[GAM-06] a merge base that git cannot read is a fault of the runner (exceptional)', async () => {
    const { result } = await gate({
      ...runOf('pass'),
      tweak: (git) => {
        git.failNext('mergeBase', 'fatal: bad object', 'no base');
        return withRanges(git, {});
      },
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: main-merge: no base',
    });
  });
});
