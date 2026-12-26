import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { planChangesText, wantsPlanChanges } from '../src/plan-changes.ts';

const BASE = '7566a135';
const MAIN = 'e'.repeat(40);
const PLAN = [
  '# Plan',
  `- **Base:** \`${BASE}\``,
  '### packages/a/src/x.ts (edit)',
  'Change `packages/a/src/y.ts:12-20`, and see packages/a/src/z.ts.',
].join('\n');

async function textOf(plan: string, seed: GitSeed = {}) {
  const git = fakeGit({ remote: { 'origin/main': MAIN }, ...seed });
  return { git, text: valueOf(await run(planChangesText(git, '/main', plan))) };
}

describe('the plan files that changed on main: unit tests generated from this BDD description: Given an approved plan with a Base line, When the order of a red run is made, Then an input names each file of the plan that changed on origin/main since that base and the new sha (PLC-01), or says that none changed (PLC-02); a plan with no Base line (PLC-03) and a git that cannot compare (PLC-04) give a text that says so and never fail the order; red gets the file, and green gets it when the plan lists no RED files (PLC-05); an empty line of the diff is no file, also when the plan text has an empty word (PLC-06)', () => {
  it('[PLC-01] a heading, a code span with lines and a bare path are found, and a changed file that the plan does not name is left out (valid)', async () => {
    const diff = 'packages/a/src/x.ts\npackages/a/src/y.ts\npackages/a/src/z.ts\nREADME.md\n';
    const { git, text } = await textOf(PLAN, { diff });
    expect(text).toBe(
      `These files of the plan changed from the plan base ${BASE} to origin/main at ${MAIN}:\n\n- \`packages/a/src/x.ts\`\n- \`packages/a/src/y.ts\`\n- \`packages/a/src/z.ts\`\n`,
    );
    expect(git.calls.find((call) => call.method === 'diff')?.args).toStrictEqual([
      '/main',
      `${BASE}..origin/main`,
      true,
    ]);
  });

  it('[PLC-02] no changed file, or only files that the plan does not name, says that no file changed (valid)', async () => {
    for (const diff of ['', 'README.md\npackages/a/src/x.tsx\n']) {
      const { text } = await textOf(PLAN, { diff });
      expect(text).toBe(
        `No file of the plan changed from the plan base ${BASE} to origin/main at ${MAIN}.\n`,
      );
    }
  });

  it('[PLC-03] a plan with no Base line, or with a Base that is no sha, is not compared and git diff does not run (invalid)', async () => {
    for (const plan of ['', 'Base: main', 'The Base: 7566a135 in a sentence']) {
      const { git, text } = await textOf(plan);
      expect(text).toContain('not compared: the plan has no `Base:` line');
      expect(text).toContain(MAIN);
      expect(git.calls.some((call) => call.method === 'diff')).toBe(false);
    }
  });

  it('[PLC-04] a git diff that fails and a main that git cannot read give a text and no failure (exceptional)', async () => {
    const git = fakeGit({ remote: {} });
    git.failNext('diff', 'fatal: bad revision');
    const text = valueOf(await run(planChangesText(git, '/main', PLAN)));
    expect(text).toContain(`not compared: git diff ${BASE}..origin/main failed`);
    expect(text).toContain('origin/main is at an unknown commit');
  });

  it('[PLC-06] a plan that ends with a line end or holds an empty code span does not list the empty path (invalid, exceptional)', async () => {
    for (const end of ['\n', ' `` ', '\n`:12`\n']) {
      const { text } = await textOf(`${PLAN}${end}`, { diff: 'README.md\n' });
      expect(text).toBe(
        `No file of the plan changed from the plan base ${BASE} to origin/main at ${MAIN}.\n`,
      );
    }
  });

  it('[PLC-05] only the state red gets the file, and green gets it too when the plan lists no RED files (valid, invalid)', () => {
    const statesFor = (noRedFiles?: boolean) =>
      WORK_STATE_NAMES.filter((state) => wantsPlanChanges(state, noRedFiles));
    expect(statesFor()).toStrictEqual(['red']);
    expect(statesFor(false)).toStrictEqual(['red']);
    expect(statesFor(true)).toStrictEqual(['red', 'green']);
  });
});
