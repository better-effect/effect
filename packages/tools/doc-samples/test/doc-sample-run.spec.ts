import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { main, runDocSamples } from '../src/doc-sample-run.ts';
import type { DocSampleReport, SampleProblem } from '../src/doc-sample-model.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import {
  SETTINGS,
  WORKSPACE,
  fenced,
  pageRootWith,
  settingsFile,
} from './support/doc-sample-fixture.ts';

const RUN_TIMEOUT_MS = 120_000;
const HANG_LIMIT_MS = 1_500;
const SETTLE_MS = 30_000;
const POLL_MS = 250;
const SCRATCH_PARENT = path.join(WORKSPACE, '.nx', 'doc-samples');
const DOCS = 'packages/alpha/docs';
const FENCE_LINE = 3;

const page = (info: string, lines: readonly string[]): readonly string[] => [
  '# Page',
  '',
  ...fenced(info, lines),
];

const PAGES: Readonly<Record<string, readonly string[]>> = {
  [`${DOCS}/ok.md`]: page('ts', ['const answer = 42;', 'console.log(answer);']),
  [`${DOCS}/ok-twin.md`]: page('ts', ['const answer = 42;', 'console.log(answer);']),
  [`${DOCS}/throws.md`]: page('ts', ["throw new Error('boom');"]),
  [`${DOCS}/rejects.md`]: page('ts', ["Promise.reject(new Error('nope'));"]),
  [`${DOCS}/type-error.md`]: page('ts', [
    "const count: number = 'text';",
    'console.log(count);',
    "throw new Error('ran');",
  ]),
  [`${DOCS}/network.md`]: page('ts', [
    'try {',
    "  await fetch('http://127.0.0.1:1');",
    '} catch {',
    "  console.log('caught');",
    '}',
  ]),
  [`${DOCS}/fragment-bad.md`]: page('ts fragment', [
    'const text: string = 1;',
    'console.log(text);',
  ]),
  [`${DOCS}/fragment-ok.md`]: page('ts fragment', ["throw new Error('never runs');"]),
  [`${DOCS}/exit-78.md`]: page('ts exit=78', ['process.exitCode = 78;']),
  [`${DOCS}/exit-78-zero.md`]: page('ts exit=78', ["console.log('zero');"]),
  [`${DOCS}/imports.md`]: page('ts', [
    "import { runMain } from '@better-effect/core';",
    'console.log(typeof runMain);',
  ]),
  'docs/agent-guide/guide.md': page('ts', [
    "import { z } from 'zod/mini';",
    "console.log(z.parse(z.string(), 'a'));",
  ]),
  'docs/agent-guide/notes.txt': page('ts', ["const unread: number = 'x';"]),
  [`${DOCS}/missing-package.md`]: page('ts', [
    "import { gone } from '@better-effect/not-a-package';",
    'console.log(gone);',
  ]),
  [`${DOCS}/signatures.md`]: page('dts', ['export declare const answer: number;']),
  'docs/recipes/recipe.md': page('ts', ["const wrong: number = 'x';", 'console.log(wrong);']),
  'packages/alpha/README.md': page('ts', ["const unread: number = 'x';"]),
  'docs/other.md': page('ts', ["const unread: number = 'x';", 'console.log(unread);']),
};

const reports: DocSampleReport[] = [];

function sharedReport(): DocSampleReport {
  const [first] = reports;
  if (first !== undefined) return first;
  const report = runDocSamples({
    pageRoot: pageRootWith(PAGES),
    workspace: WORKSPACE,
    settings: SETTINGS.run,
  });
  reports.push(report);
  return report;
}

const problemsOf = (report: DocSampleReport, file: string): readonly SampleProblem[] =>
  report.problems.filter((problem) => problem.file === file);

const scratchNames = (): ReadonlySet<string> =>
  existsSync(SCRATCH_PARENT)
    ? new Set(readdirSync(SCRATCH_PARENT).filter((name) => name.startsWith('run-')))
    : new Set();

async function leftoversSince(before: ReadonlySet<string>): Promise<readonly string[]> {
  const deadline = Date.now() + SETTLE_MS;
  let extra: readonly string[] = [];
  await expect
    .poll(
      () => {
        extra = [...scratchNames()].filter((name) => !before.has(name));
        return extra.length === 0 || Date.now() >= deadline;
      },
      { interval: POLL_MS, timeout: 2 * SETTLE_MS },
    )
    .toBe(true);
  return extra;
}

describe('doc sample run: the whole gate over fixture pages', () => {
  it(
    '[DX-19] a block that type-checks and exits 0 gives no problem; this case runs the sample for real, so it fails if the scratch folder sits under node_modules',
    () => {
      const report = sharedReport();
      expect(report.pages).toBe(16);
      expect(report.samples).toBe(15);
      expect(problemsOf(report, `${DOCS}/ok.md`)).toStrictEqual([]);
      expect(problemsOf(report, `${DOCS}/ok-twin.md`)).toStrictEqual([]);
      expect(report.problems.map(({ file }) => file).toSorted()).toStrictEqual(
        [
          `${DOCS}/exit-78-zero.md`,
          `${DOCS}/fragment-bad.md`,
          `${DOCS}/missing-package.md`,
          `${DOCS}/network.md`,
          `${DOCS}/rejects.md`,
          `${DOCS}/throws.md`,
          `${DOCS}/type-error.md`,
          'docs/other.md',
          'docs/recipes/recipe.md',
        ].toSorted(),
      );
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-20] a block with a type error gives a type problem that names the page, the page line of the error and TS2322, and the block did not run',
    () => {
      const found = problemsOf(sharedReport(), `${DOCS}/type-error.md`);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ line: FENCE_LINE + 1, column: 7, kind: 'type' });
      expect(found[0]?.message).toMatch(/^TS2322: [\s\S]*'string'[\s\S]*'number'[\s\S]*$/u);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-21] a block that throws and a block that rejects with no handler each give an exit problem on their own fence line',
    () => {
      const report = sharedReport();
      const thrown = problemsOf(report, `${DOCS}/throws.md`);
      const rejected = problemsOf(report, `${DOCS}/rejects.md`);
      expect(thrown).toHaveLength(1);
      expect(thrown[0]).toMatchObject({ line: FENCE_LINE, kind: 'exit' });
      expect(thrown[0]?.message).toMatch(/^expected 0, got 1\n[\s\S]*Error: boom[\s\S]*$/u);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toMatchObject({ line: FENCE_LINE, kind: 'exit' });
      expect(rejected[0]?.message).toMatch(/^expected 0, got 1\n[\s\S]*Error: nope[\s\S]*$/u);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-22] a block that calls fetch gives a network problem, even when it catches the error',
    () => {
      const found = problemsOf(sharedReport(), `${DOCS}/network.md`);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ line: FENCE_LINE, kind: 'network' });
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-23] a fragment with a type error fails, and a valid fragment that would throw does not run and passes',
    () => {
      const report = sharedReport();
      const bad = problemsOf(report, `${DOCS}/fragment-bad.md`);
      expect(bad).toHaveLength(1);
      expect(bad[0]).toMatchObject({ line: FENCE_LINE + 1, kind: 'type' });
      expect(problemsOf(report, `${DOCS}/fragment-ok.md`)).toStrictEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-24] a block marked exit=78 that exits 78 passes, and the same marker on a block that exits 0 gives an exit problem with both codes',
    () => {
      const report = sharedReport();
      expect(problemsOf(report, `${DOCS}/exit-78.md`)).toStrictEqual([]);
      const wrong = problemsOf(report, `${DOCS}/exit-78-zero.md`);
      expect(wrong).toHaveLength(1);
      expect(wrong[0]).toMatchObject({ line: FENCE_LINE, kind: 'exit' });
      expect(wrong[0]?.message).toBe('expected 78, got 0');
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-25] with timeoutMs set to 1500, a block that never ends gives a timeout problem',
    () => {
      const report = runDocSamples({
        pageRoot: pageRootWith({
          [`${DOCS}/hang.md`]: page('ts', ['setInterval(() => {}, 1000);']),
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
        timeoutMs: HANG_LIMIT_MS,
      });
      expect(report.problems).toHaveLength(1);
      expect(report.problems[0]).toMatchObject({
        file: `${DOCS}/hang.md`,
        line: FENCE_LINE,
        kind: 'timeout',
      });
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-26] a block that imports @better-effect/core runs against its built output, and an import of a package that does not exist gives a type problem naming the module',
    () => {
      const report = sharedReport();
      expect(problemsOf(report, `${DOCS}/imports.md`)).toStrictEqual([]);
      const missing = problemsOf(report, `${DOCS}/missing-package.md`);
      expect(missing).toHaveLength(1);
      expect(missing[0]).toMatchObject({ line: FENCE_LINE + 1, kind: 'type' });
      expect(missing[0]?.message).toMatch(
        /^TS2307: [\s\S]*'@better-effect\/not-a-package'[\s\S]*$/u,
      );
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-27] two runs over the same pages give the same problems in the same order',
    () => {
      const first = sharedReport();
      const second = runDocSamples({
        pageRoot: pageRootWith(PAGES),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      const places = (report: DocSampleReport) =>
        report.problems.map(({ file, line, column, kind }) => [file, line, column, kind]);
      expect(places(second)).toStrictEqual(places(first));
      const files = first.problems.map(({ file }) => file);
      expect(files).toStrictEqual(files.toSorted());
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-28] after a passing run and after a failing run, the scratch parent holds no run folder that was not there before',
    async () => {
      const before = scratchNames();
      const passing = runDocSamples({
        pageRoot: pageRootWith({ [`${DOCS}/ok.md`]: PAGES[`${DOCS}/ok.md`] ?? [] }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(passing.problems).toStrictEqual([]);
      expect(passing.samples).toBe(1);
      expect(await leftoversSince(before)).toStrictEqual([]);
      const failing = runDocSamples({
        pageRoot: pageRootWith({
          [`${DOCS}/type-error.md`]: PAGES[`${DOCS}/type-error.md`] ?? [],
          [`${DOCS}/throws.md`]: PAGES[`${DOCS}/throws.md`] ?? [],
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(failing.problems.length).toBeGreaterThan(0);
      expect(await leftoversSince(before)).toStrictEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-30] a README.md next to packages is not read, and pages at any depth under docs are read',
    () => {
      const report = sharedReport();
      expect(problemsOf(report, 'packages/alpha/README.md')).toStrictEqual([]);
      const other = problemsOf(report, 'docs/other.md');
      expect(other).toHaveLength(1);
      expect(other[0]).toMatchObject({ line: FENCE_LINE + 1, column: 7, kind: 'type' });
      const recipe = problemsOf(report, 'docs/recipes/recipe.md');
      expect(recipe).toHaveLength(1);
      expect(recipe[0]).toMatchObject({ line: FENCE_LINE + 1, column: 7, kind: 'type' });
    },
    RUN_TIMEOUT_MS,
  );

  it(
    '[DX-40] an agent-guide page with a zod/mini sample runs and counts as a sample',
    () => {
      const report = sharedReport();
      expect(problemsOf(report, 'docs/agent-guide/guide.md')).toStrictEqual([]);
      expect(report.samples).toBe(15);
    },
    RUN_TIMEOUT_MS,
  );

  it('[DX-41] [regression] a text file in the agent guide is not read', () => {
    expect(problemsOf(sharedReport(), 'docs/agent-guide/notes.txt')).toStrictEqual([]);
  });
});

describe('doc sample run: pages with nothing to run', () => {
  const capture = useConsoleCapture();

  it('[DX-29] a page root with no page, and a page with only dts blocks, give zero samples and no problem', () => {
    const empty = runDocSamples({
      pageRoot: pageRootWith({}),
      workspace: WORKSPACE,
      settings: SETTINGS.run,
    });
    const noPages = { pages: 0, samples: 0, problems: [], references: 0 };
    expect(empty).toStrictEqual(noPages);
    const signatures = runDocSamples({
      pageRoot: pageRootWith({ [`${DOCS}/signatures.md`]: PAGES[`${DOCS}/signatures.md`] ?? [] }),
      workspace: WORKSPACE,
      settings: SETTINGS.run,
    });
    const onlySignatures = { pages: 1, samples: 0, problems: [], references: 0 };
    expect(signatures).toStrictEqual(onlySignatures);
  });

  it('[DOCI-11] acceptance DC-11: docs pages are read at every depth and package docs stay one level deep', () => {
    const report = runDocSamples({
      pageRoot: pageRootWith({
        'docs/deep/er/page.md': page('ts', ['const answer = 42;', 'console.log(answer);']),
        'packages/alpha/docs/sub/page.md': page('ts', ["const answer: number = 'text';"]),
      }),
      workspace: WORKSPACE,
      settings: SETTINGS.run,
    });
    expect(report.pages).toBe(1);
    expect(report.samples).toBe(1);
    expect(report.problems).toStrictEqual([]);
  });

  it('[DOCI-12] acceptance DC-12: main reports reference blocks before the unchanged summary', () => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    const root = pageRootWith({
      [`${DOCS}/references.md`]: [
        ...fenced('ts reference', ['not valid TypeScript']),
        ...fenced('typescript reference', ['also not valid TypeScript']),
        ...fenced('ts', ['const answer = 42;', 'console.log(answer);']),
      ],
    });
    expect(main(['--config', settingsFile(), '--pages', root], WORKSPACE)).toBe(0);
    const lines = [
      'doc-samples: 2 reference blocks, not checked',
      'doc-samples: 0 problems in 1 samples of 1 pages',
    ];
    expect(capture.logs).toStrictEqual(lines);
    expect(capture.errors).toStrictEqual([]);
  });

  it('[DX-31] [regression] main with an unknown option prints the usage and returns 2, and main with --pages naming a clean page root returns 0', () => {
    const config = ['--config', settingsFile()];
    expect(main([...config, '--bogus'], WORKSPACE)).toBe(2);
    expect(capture.errors.join('\n')).toContain('--pages <dir>');
    capture.errors.splice(0);
    const clean = pageRootWith({ [`${DOCS}/signatures.md`]: PAGES[`${DOCS}/signatures.md`] ?? [] });
    expect(main([...config, '--pages', clean], WORKSPACE)).toBe(0);
    expect(capture.logs.at(-1)).toBe('doc-samples: 0 problems in 0 samples of 1 pages');
    expect(capture.errors).toStrictEqual([]);
    const marked = pageRootWith({ [`${DOCS}/skipped.md`]: page('ts skip', ['const a = 1;']) });
    expect(main([...config, '--pages', marked], WORKSPACE)).toBe(1);
    expect(capture.errors.join('\n')).toContain(`${DOCS}/skipped.md:${String(FENCE_LINE)} marker:`);
    expect(capture.logs.at(-1)).toBe('doc-samples: 1 problems in 0 samples of 1 pages');
  });
});
