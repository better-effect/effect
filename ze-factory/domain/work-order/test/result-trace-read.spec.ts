import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { fakeFiles, SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';
import { readResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';

const DIR = SAMPLE_RUN_DIR;
const MAIN = '/Users/me/work/effect';
const TREE = '/Users/me/work/effect/.worktrees/wt-1';

function contextOf(prefixes?: readonly string[]): Omit<ResultContext, 'facts'> {
  return {
    runId: SAMPLE_RUN,
    state: 'plan',
    issue: 3562,
    vendor: 'claude',
    runDir: DIR,
    allowed: ['comment'],
    done: [],
    pickPosted: false,
    ...(prefixes === undefined ? {} : { prefixes }),
  };
}

async function readOf(read: readonly string[], prefixes?: readonly string[]) {
  const files = fakeFiles();
  const result = sampleResult({
    outcome: 'completed',
    releaseReason: 'done',
    effects: [],
    trace: { read, offPath: [] },
  });
  await run(files.runs.write(DIR, 'result.json', JSON.stringify(result)));
  const outcome = await run(readResult(files.runs, contextOf(prefixes)));
  return outcome.kind === 'ok' ? outcome.value : undefined;
}

describe('the paths of trace.read: unit tests generated from this BDD description. Given a result whose trace.read holds absolute paths under the main clone or the worktree of the run, When the runner reads the result, Then it cuts those two prefixes before the check and keeps the relative paths (TRD-01), a path outside both folders is still refused as absolute (TRD-02), a path with .. is refused (TRD-03), and a result with no prefixes keeps the old rule (TRD-04)', () => {
  it('[TRD-01] an absolute path under the main clone or the worktree becomes a path relative to it, and a relative path stays (valid)', async () => {
    const read = await readOf(
      [`${MAIN}/ai-sdlc/routes/in-red.md`, `${TREE}/src/a.ts`, 'ai-sdlc/routes/in-plan.md'],
      [MAIN, TREE],
    );
    expect(read).toMatchObject({
      kind: 'ok',
      result: {
        trace: {
          read: ['ai-sdlc/routes/in-red.md', 'src/a.ts', 'ai-sdlc/routes/in-plan.md'],
        },
      },
    });
  });

  it('[TRD-02] an absolute path outside the main clone and the worktree is refused (invalid)', async () => {
    const read = await readOf(['/etc/passwd'], [MAIN, TREE]);
    expect(read).toStrictEqual({
      kind: 'invalid',
      problems: [
        { path: '/trace/read/0', message: '/etc/passwd must be a relative path without ..' },
      ],
    });
  });

  it('[TRD-03] a path with .. is refused also under a known prefix (invalid)', async () => {
    const read = await readOf([`${MAIN}/../secret`], [MAIN]);
    expect(read).toMatchObject({ kind: 'invalid' });
    const plain = await readOf(['a/../b'], [MAIN]);
    expect(plain).toMatchObject({ kind: 'invalid' });
  });

  it('[TRD-04] with no prefixes an absolute path is refused as before, and a prefix that only starts the same letters is not cut (exceptional)', async () => {
    const none = await readOf([`${MAIN}/x.md`]);
    expect(none).toMatchObject({ kind: 'invalid' });
    const near = await readOf([`${MAIN}-other/x.md`], [MAIN]);
    expect(near).toMatchObject({ kind: 'invalid' });
  });
});
