import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import {
  checkScript,
  readRepoFile,
  stepsOf,
  targetsOfStep,
  workflow,
} from '../../../packages/tools/repo-checks/test/support/ci-workflow-test-support.ts';
import { RULE_MESSAGES, checkDocSamples } from '../docs-samples.ts';
import type { SampleFinding } from '../docs-samples.ts';
import { fenced, pageRootWith } from './support/doc-sample-fixture.ts';

const RUN_MAIN_PAGE = 'packages/core/docs/run-main.md';
const SAMPLE_FENCE = /^```ts exit=78$/mu;
const SIGNATURE_FENCE = /^```dts$/mu;
const RUN_MAIN_NAME_PAGES: readonly string[] = [
  'packages/core/docs/main-options.md',
  'packages/core/docs/main-args.md',
  'packages/core/docs/main-signal.md',
  'packages/core/docs/default-signals.md',
  'packages/core/docs/default-exit-timeout.md',
];
const RUN_MAIN_NAME_EXPORTS: Readonly<Record<(typeof RUN_MAIN_NAME_PAGES)[number], string>> = {
  'packages/core/docs/main-options.md': 'MainOptions',
  'packages/core/docs/main-args.md': 'MainArgs',
  'packages/core/docs/main-signal.md': 'MainSignal',
  'packages/core/docs/default-signals.md': 'DEFAULT_SIGNALS',
  'packages/core/docs/default-exit-timeout.md': 'DEFAULT_EXIT_TIMEOUT',
};
const EXAMPLES_HEADING = '\n## Examples\n';
const CORE_SAMPLE = /^```ts\n[^`]*from '@better-effect\/core';\n[^`]*^```$/mu;
const WORK_PAGE = 'packages/core/docs/work.md';
const WORK_SAMPLE =
  /^```ts\n[^`]*import type \{ Work \} from '@better-effect\/core';\n[^`]*^```$/mu;

function projectTargets(): unknown {
  const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
  return typeof project === 'object' && project !== null && 'targets' in project
    ? project.targets
    : undefined;
}

describe('doc sample gate: wiring', () => {
  it('[DX-32] the tools target doc-samples runs node tools/scripts/doc-sample-run.ts, is not cached and depends on the build of every package', () => {
    expect(projectTargets()).toMatchObject({
      'doc-samples': {
        cache: false,
        executor: 'nx:run-commands',
        dependsOn: [{ projects: ['packages/*'], target: 'build' }],
        options: { command: 'node tools/scripts/doc-sample-run.ts' },
      },
    });
  });

  it('[DX-43] the tools target test-docs depends on the build of core and of every package', () => {
    expect(projectTargets()).toMatchObject({
      'test-docs': {
        dependsOn: [
          { projects: ['core'], target: 'build' },
          { projects: ['packages/*'], target: 'build' },
        ],
      },
    });
  });

  it('[DX-33] the check script of the root package.json runs doc-samples', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain('doc-samples');
  });

  it('[DX-34] the runMain page marks its sample "ts exit=78", and the signature block is still dts', () => {
    const page = readRepoFile(RUN_MAIN_PAGE);
    expect(page).toMatch(SAMPLE_FENCE);
    expect(page).toMatch(SIGNATURE_FENCE);
    expect(page.match(/^```ts$/gmu)).toBeNull();
  });

  it('[DX-35] each page of the five runMain names holds a ts sample that imports from @better-effect/core, below Examples', () => {
    for (const page of RUN_MAIN_NAME_PAGES) {
      const [, examples = ''] = readRepoFile(page).split(EXAMPLES_HEADING);
      const [prose = ''] = examples.split(/^```/mu);
      const exportName = RUN_MAIN_NAME_EXPORTS[page] ?? '';
      expect(examples, page).not.toContain('No examples yet.');
      const definition = prose.split('\n').find((line) => {
        const [, name] = /^`([^`]+)` is .+[.!?]$/u.exec(line) ?? [];
        return name === exportName || name?.startsWith(`${exportName}<`) === true;
      });
      expect(definition, page).toBeDefined();
      expect(examples, page).toMatch(CORE_SAMPLE);
    }
  });

  it('[DX-36] the Work page holds a ts sample that imports the type Work from @better-effect/core, below Examples', () => {
    const [, examples = ''] = readRepoFile(WORK_PAGE).split(EXAMPLES_HEADING);
    expect(examples).not.toContain('No examples yet.');
    expect(examples).toMatch(WORK_SAMPLE);
  });
});

const SCRIPT = path.resolve(import.meta.dirname, '../docs-samples.ts');
const SPAWN_TIMEOUT_MS = 60_000;
const RULE = 'wildcard-module-syntax';
const PAGE = 'docs/page.md';
const WILDCARD = "import * as z from 'zod/mini';";
const NAMED_FIX = "import { z } from 'zod/mini'";
const GATE = 'docs-samples';

const wildcardAt = (line: number, file = PAGE): SampleFinding => ({ file, line, rule: RULE });

const findingsOf = (lines: readonly string[]): readonly SampleFinding[] =>
  checkDocSamples(pageRootWith({ [PAGE]: lines })).findings;

describe('docs sample check: wildcard imports and exports', () => {
  it('[DSW-01] each wildcard form is reported at its page line, and the message names the fix (invalid) @DL-264', () => {
    const forms = [
      WILDCARD,
      "import type * as types from './types.ts';",
      "import base, * as rest from './base.ts';",
      "export * from './all.ts';",
      "export type * from './types.ts';",
      "export * as tools from './tools.ts';",
      "export type * as shapes from './shapes.ts';",
    ];

    expect(findingsOf(['# Page', '', ...fenced('ts', forms)])).toEqual(
      [4, 5, 6, 7, 8, 9, 10].map((line) => wildcardAt(line)),
    );
    expect(RULE_MESSAGES[RULE]).toContain(NAMED_FIX);
  });

  it('[DSW-02] [regression] named, default, side-effect and empty forms pass (valid)', () => {
    const forms = [
      `${NAMED_FIX};`,
      "import type { Shape } from './shape.ts';",
      "import base from './base.ts';",
      "import other, { part as piece } from './other.ts';",
      "import './setup.ts';",
      "import {} from './empty.ts';",
      "export { load } from './load.ts';",
      "export type { Row } from './row.ts';",
      'export { piece as part };',
      'export {};',
      'export default base;',
    ];

    expect(checkDocSamples(pageRootWith({ [PAGE]: fenced('ts', forms) }))).toEqual({
      checked: [PAGE],
      findings: [],
    });
  });

  it('[DSW-03] a wildcard in a string, a template or a comment is not reported, and a real one below them is (valid, invalid) @DL-329', () => {
    const lines = [
      `const quoted = "${WILDCARD}";`,
      'const template = `',
      WILDCARD,
      "export * from './all.ts';",
      '`;',
      `// ${WILDCARD}`,
      '/*',
      "export * as tools from './tools.ts';",
      '*/',
      WILDCARD,
    ];

    expect(findingsOf(fenced('ts', lines))).toEqual([wildcardAt(11)]);
  });
});

describe('docs sample check: where wildcards are read', () => {
  it('[DSW-04] typescript and tsx blocks are read, and a sh block is not (valid, invalid)', () => {
    const lines = [
      ...fenced('typescript', [WILDCARD]),
      ...fenced('sh', [WILDCARD]),
      ...fenced('tsx', ['const view = <div>hi</div>;', WILDCARD]),
    ];

    expect(findingsOf(lines)).toEqual([wildcardAt(2), wildcardAt(9)]);
  });

  it('[DSW-05] recipe pages, architecture pages and the doc pages of a package are read (invalid)', () => {
    const pages = [
      'docs/architecture/arc42/page.md',
      'docs/recipes/page.md',
      'packages/alpha/docs/page.md',
    ];
    const root = pageRootWith(
      Object.fromEntries(pages.map((page) => [page, fenced('ts', [WILDCARD])])),
    );

    expect(checkDocSamples(root)).toEqual({
      checked: pages,
      findings: pages.map((page) => wildcardAt(2, page)),
    });
  });

  it('[DSW-06] an import over several lines in an unclosed block is reported at its first line (exceptional)', () => {
    const lines = ['```ts', 'const first = 1;', 'import * as', '  z', "  from 'zod/mini';"];

    expect(findingsOf(lines)).toEqual([wildcardAt(3)]);
  });
});

describe('docs sample check: the command on a wildcard', () => {
  const git = (root: string, args: readonly string[]): void => {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
    const { status, stderr } = spawnSync('git', [...identity, ...args], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(status, stderr).toBe(0);
  };

  const commandAfter = (
    committed: readonly string[],
    current: readonly string[],
  ): { readonly code: number | null; readonly output: string } => {
    const root = pageRootWith({ [PAGE]: fenced('ts', [WILDCARD]), 'docs/other.md': ['# Other'] });
    git(root, ['init', '-q']);
    if (committed.length > 0) git(root, ['add', ...committed]);
    git(root, ['commit', '-q', '--allow-empty', '-m', 'base']);
    git(root, ['add', ...current]);
    const child = spawnSync(execPath, [SCRIPT, root, '--base', 'HEAD'], { encoding: 'utf8' });
    return { code: child.status, output: `${child.stdout}${child.stderr}` };
  };

  it(
    '[DSW-07] a wildcard in a touched page is printed with its place, rule and fix, and the exit code is 1 (invalid)',
    () => {
      const { code, output } = commandAfter([], ['.']);

      expect(output).toContain(`${PAGE}:2 ${RULE}: ${RULE_MESSAGES[RULE]}`);
      expect(output).not.toContain('warning:');
      expect(code).toBe(1);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DSW-08] a wildcard in a page that is not touched is a warning, and the exit code is 0 (valid)',
    () => {
      const { code, output } = commandAfter([PAGE], ['docs/other.md']);

      expect(output).toContain(`warning: ${PAGE}:2 ${RULE}: ${RULE_MESSAGES[RULE]}`);
      expect(code).toBe(0);
    },
    SPAWN_TIMEOUT_MS,
  );

  it('[DSW-09] [regression] the check script and the CI workflow run the docs-samples gate (valid)', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain(GATE);
    expect(stepsOf(workflow()).flatMap(targetsOfStep)).toContain(GATE);
  });
});
