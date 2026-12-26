import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { valueOf } from '@better-effect/tools-test-support/results';
import { PlanReadersError, run } from '../src/index.ts';
import type { Outcome, Sources } from '../src/index.ts';

const GUIDE = 'docs/plan-guide.md';
const PLAN = '/plans/plan.md';
const CHANGED = 'packages/a/src/changed.ts';
const INDEX = 'packages/a/src/index.ts';
const CALLER = 'packages/b/src/caller.ts';

const FILES: Readonly<Record<string, string>> = Object.freeze({
  'packages/a/package.json': JSON.stringify({
    name: '@x/a',
    exports: { '.': { '@better-effect/source': './src/index.ts' } },
  }),
  [CHANGED]: 'export const alpha = 1;\nexport const beta = 2;\nexport default alpha;\n',
  [INDEX]: "export { alpha as first } from './changed.ts';\nexport * from './changed.ts';\n",
  [CALLER]: "import { first } from '@x/a';\nfirst;\n",
  'packages/b/src/beta.ts': "import { beta } from '@x/a';\nbeta;\n",
  'packages/b/src/whole.ts': "import * as a from '@x/a';\na.beta;\n",
  'packages/b/src/side.ts': "import '@x/a';\n",
});

function sourcesOf(plan: string, files: Readonly<Record<string, string>>): Sources {
  return {
    readText: (file) =>
      op<{ errors: PlanReadersError }>('read-text')(async (ctx) => {
        const text = file === PLAN ? plan : files[path.posix.relative('/repo', file)];
        if (text === undefined) {
          return ctx.fail(new PlanReadersError({ message: `cannot read ${file}` }));
        }
        return Promise.resolve(text);
      }),
    trackedPaths: () => op('tracked-paths')(async () => Promise.resolve(Object.keys(files))),
    issueBody: () => op('issue-body')(async () => Promise.resolve(plan)),
  };
}

async function outcomeOf(
  plan: string,
  args: readonly string[] = ['--plan', PLAN, '--report', 'importers'],
): Promise<Outcome> {
  return valueOf(
    await runOp(run(['--guide', GUIDE, '--root', '/repo', ...args], sourcesOf(plan, FILES))),
  );
}

function planOf(what: string, readers: readonly string[] = [], extra = ''): string {
  return [
    '## How',
    '',
    `### ${CHANGED}`,
    '',
    '- Who: GREEN.',
    `- What: ${what}`,
    '- Where: beside `beta`.',
    extra,
    '### Readers',
    '',
    ...readers,
  ].join('\n');
}

function pathsOf(outcome: Outcome): readonly string[] {
  return outcome.lines.flatMap((line) => /^ {2}(\S+) \(/u.exec(line)?.[1] ?? []);
}

describe('unit tests generated from this BDD description: Given a plan that changes an exported name, When plan-readers reports the importers, Then it names each importer that the plan does not list', () => {
  it('[PLR-25] an importer through a renamed re-export of a barrel is reported with the changed name (invalid)', async () => {
    const outcome = await outcomeOf(planOf('rename `alpha`.'));
    expect(outcome.code).toBe(1);
    expect(outcome.lines[0]).toBe(
      'plan-readers: the plan does not list 2 files that import a changed name (alpha).',
    );
    expect(pathsOf(outcome)).toStrictEqual([CALLER, 'packages/b/src/whole.ts']);
    expect(outcome.lines.at(-1)).toBe(`Guide: ${GUIDE}`);
  });

  it('[PLR-26] an importer through a star re-export is reported, and a side-effect import is not (invalid)', async () => {
    const outcome = await outcomeOf(planOf('remove `beta()`.'));
    expect(pathsOf(outcome)).toStrictEqual(['packages/b/src/beta.ts', 'packages/b/src/whole.ts']);
  });

  it('[PLR-27] a listed importer, a stays green line and a settled name are not reported (valid)', async () => {
    const block = `### ${CALLER}\n\n- What: follow.\n`;
    const green = '- `packages/b/src/whole.ts`: stays green, it reads beta only';
    expect(await outcomeOf(planOf('rename `alpha`.', [green], block))).toStrictEqual({
      code: 0,
      lines: ['plan-readers: the plan lists every importer of a changed name.'],
    });
    const settled = '- `alpha`: the new parameter is optional, each caller compiles';
    expect((await outcomeOf(planOf('widen `alpha`.', [settled]))).code).toBe(0);
    expect((await outcomeOf(planOf('widen `alpha`.', ['- `alpha`']))).code).toBe(1);
  });

  it('[PLR-28] a name outside the What line, and a name that the file does not export, change nothing (valid)', async () => {
    expect((await outcomeOf(planOf('add `gamma` and keep alpha.'))).code).toBe(0);
  });

  it('[PLR-29] a name in a fence of the What line is a changed name (invalid)', async () => {
    const fence = ['add a parameter:', '', '```ts', '# alpha', 'beta(input: string)', '```'];
    const outcome = await outcomeOf(planOf(fence.join('\n')));
    expect(outcome.lines[0]).toContain('(alpha, beta)');
  });

  it('[PLR-30] an unknown report, and the importers of bare paths, are usage errors (invalid)', async () => {
    const plan = planOf('rename `alpha`.');
    expect((await outcomeOf(plan, ['--plan', PLAN, '--report', 'all'])).code).toBe(2);
    expect((await outcomeOf(plan, ['--paths', CHANGED, '--report', 'importers'])).code).toBe(2);
  });
});
