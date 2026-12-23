import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';
import {
  findReaders,
  parsePlan,
  PlanReadersError,
  readRepository,
  renderReport,
  run,
} from '../../../packages/tools/plan-readers/src/index.ts';
import type {
  Outcome,
  RepositoryIndex,
  Sources,
} from '../../../packages/tools/plan-readers/src/index.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
}

function tempFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-readers-'));
  roots.push(root);
  return root;
}

function repository(files: Readonly<Record<string, string>>): string {
  const root = tempFolder();
  git(root, ['init', '-q', '-b', 'main']);
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git(root, ['add', '-A']);
  return root;
}

function diskSources(issue: string): Sources {
  return {
    readText: (file) =>
      op<{ errors: PlanReadersError }>('read-text')(async (ctx) => {
        if (!existsSync(file)) {
          return ctx.fail(new PlanReadersError({ message: `cannot read ${file}` }));
        }
        return Promise.resolve(readFileSync(file, 'utf8'));
      }),
    trackedPaths: (root) =>
      op<{ errors: PlanReadersError }>('tracked-paths')(async () =>
        Promise.resolve(
          git(root, ['ls-files', '-z'])
            .split('\0')
            .filter((entry) => entry !== ''),
        ),
      ),
    issueBody: () =>
      op<{ errors: PlanReadersError }>('issue-body')(async () => Promise.resolve(issue)),
  };
}

async function outcomeOf(args: readonly string[], root: string, issue = ''): Promise<Outcome> {
  return valueOf(await runOp(run([...args, '--root', root], diskSources(issue))));
}

function planFile(text: string): string {
  const file = path.join(tempFolder(), 'plan.md');
  writeFileSync(file, text);
  return file;
}

function planText(headings: readonly string[], readerLines: readonly string[] = []): string {
  const blocks = headings.map((heading) => `### ${heading}\n\n- Who: someone\n`);
  const readers = readerLines.length === 0 ? [] : [`### Readers\n\n${readerLines.join('\n')}\n`];
  return ['## 🛠️ How (one PR closes its issue)\n', ...blocks, ...readers].join('\n');
}

function mentions(outcome: Outcome, text: string): boolean {
  return outcome.lines.some((line) => line.includes(text));
}

const CHANGED = 'packages/a/src/changed.ts';
const INDEX = 'packages/a/src/index.ts';
const DIRECT_SPEC = 'packages/a/test/direct.spec.ts';

function baseFiles(): Record<string, string> {
  return {
    'packages/a/package.json': JSON.stringify({
      name: '@better-effect/a',
      exports: { '.': { '@better-effect/source': './src/index.ts' } },
    }),
    [CHANGED]:
      'export const alpha = 1;\nexport function provideValue(): number {\n  return 2;\n}\nexport const hidden = 3;\n',
    [INDEX]: "export { alpha, provideValue } from './changed.ts';\n",
    [DIRECT_SPEC]: "import { alpha } from '../src/changed.ts';\nalpha;\n",
  };
}

describe('plan-readers', () => {
  it('[PLR-01] Given a plan that changes a file imported by a spec that is not in the plan, when the tool runs, then it exits 1 and names the spec and the import', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([CHANGED]))], root);
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some(
        (line) => line.includes(DIRECT_SPEC) && line.includes('imports ../src/changed.ts'),
      ),
    ).toBe(true);
  });

  it('[PLR-02] Given a reader named on a stays green line, when the tool runs, then it does not report that reader', async () => {
    const root = repository(baseFiles());
    const text = planText(
      [CHANGED, INDEX],
      [`- \`${DIRECT_SPEC}\`: stays green — it reads alpha and nothing that changes`],
    );
    const outcome = await outcomeOf(['--plan', planFile(text)], root);
    expect(mentions(outcome, DIRECT_SPEC)).toBe(false);
    expect(outcome.code).toBe(0);
  });

  it('[PLR-03] Given a changed file named in a tsconfig include, when the tool runs, then it reports the config file', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/tsconfig.lib.json': JSON.stringify({ include: ['src/**/*.ts'] }),
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, 'packages/a/tsconfig.lib.json')).toBe(true);
  });

  it('[PLR-04] Given a plan whose readers are all listed, when the tool runs, then it exits 0 and prints one line', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(
      ['--plan', planFile(planText([CHANGED, INDEX, DIRECT_SPEC]))],
      root,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toHaveLength(1);
  });

  it('[PLR-05] Given a changed file that has other readers, when the tool reports, then the message has the count line, the Fix line, one line for each reader with its reason in brackets and the Guide line', () => {
    const lines = renderReport(
      [CHANGED],
      [
        { path: DIRECT_SPEC, reason: 'imports ../src/changed.ts' },
        { path: INDEX, reason: 're-exports ./changed.ts' },
      ],
    );
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('2');
    expect(lines[1]?.startsWith('Fix:')).toBe(true);
    expect(lines[2]).toContain(DIRECT_SPEC);
    expect(lines[2]).toContain('(imports ../src/changed.ts)');
    expect(lines[3]).toContain(INDEX);
    expect(lines[3]).toContain('(re-exports ./changed.ts)');
    expect(lines[4]?.startsWith('Guide:')).toBe(true);
  });

  it('[PLR-06] Given a changed file named in a project.json, when the tool runs, then it reports the project.json', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/project.json': JSON.stringify({
        targets: { run: { options: { command: 'node {projectRoot}/src/changed.ts' } } },
      }),
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, 'packages/a/project.json')).toBe(true);
  });

  it('[PLR-07] Given a changed file of a package, when the tool runs, then it reports only the generated files whose generator reads the changed file', async () => {
    const root = repository({
      ...baseFiles(),
      '.gitattributes': [
        'packages/*/etc/*.api.md linguist-generated=true generator=nx:api-report-write',
        'packages/*/docs/*.md linguist-generated=true generator=nx:doc-pages',
        'packages/a/gen/** linguist-generated=true generator=script:package.json:gen:out',
        'packages/a/gen2/** linguist-generated=true generator=script:package.json:gen:other',
        '',
      ].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        scripts: {
          'gen:out': 'node packages/a/scripts/gen.ts',
          'gen:other': 'node packages/a/scripts/other.ts',
        },
      }),
      'packages/a/scripts/gen.ts': "import { alpha } from '../src/changed.ts';\nalpha;\n",
      'packages/a/scripts/other.ts': 'export const other = 1;\n',
      'packages/a/etc/a.api.md': 'report\n',
      'packages/a/docs/alpha.md': 'page\n',
      'packages/a/docs/provide-value.md': 'page\n',
      'packages/a/docs/hidden.md': 'page\n',
      'packages/a/docs/unrelated.md': 'page\n',
      'packages/a/gen/out.md': 'out\n',
      'packages/a/gen2/out.md': 'out\n',
      'packages/b/package.json': JSON.stringify({
        name: '@better-effect/b',
        exports: { '.': { '@better-effect/source': './src/index.ts' } },
      }),
      'packages/b/src/index.ts': 'export const bee = 1;\n',
      'packages/b/etc/b.api.md': 'report\n',
      'packages/b/docs/bee.md': 'page\n',
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, 'packages/a/etc/a.api.md')).toBe(true);
    expect(mentions(outcome, 'packages/a/docs/alpha.md')).toBe(true);
    expect(mentions(outcome, 'packages/a/docs/provide-value.md')).toBe(true);
    expect(mentions(outcome, 'packages/a/gen/**')).toBe(true);
    expect(mentions(outcome, 'packages/a/docs/hidden.md')).toBe(false);
    expect(mentions(outcome, 'packages/a/docs/unrelated.md')).toBe(false);
    expect(mentions(outcome, 'packages/a/gen2/**')).toBe(false);
    expect(mentions(outcome, 'packages/b/etc/b.api.md')).toBe(false);
    expect(mentions(outcome, 'packages/b/docs/bee.md')).toBe(false);
  });

  it('[PLR-08] Given a spec that imports an entry that re-exports the changed file through a chain with a cycle, when the tool runs, then it reports the spec that names an export and not the spec that names none', async () => {
    const root = repository({
      ...baseFiles(),
      [INDEX]: "export * from './mid.ts';\n",
      'packages/a/src/mid.ts': "export * from './changed.ts';\nexport * from './index.ts';\n",
      'packages/a/test/names.spec.ts':
        "import * as Pkg from '../src/index.ts';\nPkg.provideValue();\n",
      'packages/a/test/silent.spec.ts': "import * as Pkg from '../src/index.ts';\nPkg;\n",
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some(
        (line) =>
          line.includes('packages/a/test/names.spec.ts') &&
          line.includes(`names provideValue (via ${INDEX})`),
      ),
    ).toBe(true);
    expect(mentions(outcome, 'packages/a/test/silent.spec.ts')).toBe(false);
  });

  it('[PLR-09] Given a reader that the plan lists as a file of its own, when the tool runs, then the reader counts as listed and is not reported', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([CHANGED, DIRECT_SPEC]))], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, DIRECT_SPEC)).toBe(false);
    expect(mentions(outcome, INDEX)).toBe(true);
  });

  it('[PLR-10] Given a bad option, a missing plan file or an unreadable path, when the tool runs, then it exits 2 and prints the usage', async () => {
    const root = repository(baseFiles());
    const missingPlan = path.join(tempFolder(), 'absent.md');
    const badOption = await outcomeOf(['--bogus', 'value'], root);
    const noInput = await outcomeOf([], root);
    const noFile = await outcomeOf(['--plan', missingPlan], root);
    const untracked = await outcomeOf(['--paths', 'packages/a/src/never-added.ts'], root);
    for (const outcome of [badOption, noInput, noFile, untracked]) {
      expect(outcome.code).toBe(2);
      expect(outcome.lines.join('\n')).toContain('usage');
    }
  });

  it('[PLR-13] Given a heading with a backtick path, a trailing note, a list of short names, a group, a joined and path or a glob, when the plan is read, then each heading gives its paths', () => {
    const tracked = new Set(['pnpm-lock.yaml', 'tsconfig.json']);
    const rows: readonly (readonly [string, readonly string[]])[] = [
      [
        'packages/lint/src/rules/no-zod-classic-in-mini.ts, prefer-zod-mini.ts (new, RED stubs)',
        [
          'packages/lint/src/rules/no-zod-classic-in-mini.ts',
          'packages/lint/src/rules/prefer-zod-mini.ts',
        ],
      ],
      [
        '`packages/lint/src/rules/no-wire-deps.ts` (new, stub)',
        ['packages/lint/src/rules/no-wire-deps.ts'],
      ],
      [
        'packages/lint/src/rules/migrate-cli.ts and packages/lint/src/rules/migrate-cli/*.ts (new)',
        ['packages/lint/src/rules/migrate-cli.ts', 'packages/lint/src/rules/migrate-cli/*.ts'],
      ],
      [
        'pnpm-lock.yaml, tsconfig.json, tools/tsconfig.lib.json (generated)',
        ['pnpm-lock.yaml', 'tsconfig.json', 'tools/tsconfig.lib.json'],
      ],
      [
        'packages/tools/plan-readers/src/{plan-readers.ts, plan.ts, readers.ts, repository.ts, errors.ts, index.ts}',
        [
          'packages/tools/plan-readers/src/plan-readers.ts',
          'packages/tools/plan-readers/src/plan.ts',
          'packages/tools/plan-readers/src/readers.ts',
          'packages/tools/plan-readers/src/repository.ts',
          'packages/tools/plan-readers/src/errors.ts',
          'packages/tools/plan-readers/src/index.ts',
        ],
      ],
      [
        'packages/tools/plan-readers/{package.json, project.json, tsconfig.json, tsconfig.lib.json}',
        [
          'packages/tools/plan-readers/package.json',
          'packages/tools/plan-readers/project.json',
          'packages/tools/plan-readers/tsconfig.json',
          'packages/tools/plan-readers/tsconfig.lib.json',
        ],
      ],
    ];
    for (const [heading, expected] of rows) {
      const plan = parsePlan(planText([heading]), tracked);
      expect(plan.listed.toSorted()).toEqual(expected.toSorted());
      expect(plan.unparsed).toEqual([]);
    }
  });

  it('[PLR-14] Given a heading that is not a file block, then it is ignored; given a heading with a path-shaped part and no path, then the tool prints unparsed heading and exits 1', async () => {
    const ignored = parsePlan(planText(['RED', 'Readers', 'The plan in words']), new Set());
    expect(ignored.listed).toEqual([]);
    expect(ignored.unparsed).toEqual([]);
    const open = 'packages/a/src/{one.ts, two.ts';
    const plan = parsePlan(planText([open]), new Set());
    expect(plan.unparsed).toEqual([open]);
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([open]))], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, `unparsed heading: ${open}`)).toBe(true);
  });

  it('[PLR-15] Given a Readers line that is a list item with a path and more text after it, when the plan is read, then the path is a reader that stays green', () => {
    const text = [
      planText(['packages/a/src/changed.ts']),
      '### 🔎 Readers\n',
      '- `packages/a/test/one.spec.ts`: stays green — reads alpha only',
      '- packages/a/test/two.spec.ts keeps passing',
      '- `packages/a/test/three.spec.ts`',
      '- packages/a/test/four.spec.ts',
      '- packages/a/test/glob/*.spec.ts: all of them stay green',
      '',
    ].join('\n');
    const plan = parsePlan(text, new Set());
    expect(plan.staysGreen.toSorted()).toEqual([
      'packages/a/test/glob/*.spec.ts',
      'packages/a/test/one.spec.ts',
      'packages/a/test/two.spec.ts',
    ]);
  });

  it('[PLR-16] Given the plan text of this issue, when the tool runs with --plan, then it does not exit 2', async () => {
    const text = [
      planText([
        'tools/scripts/test/plan-readers.spec.ts',
        'packages/tools/plan-readers/src/{plan-readers.ts, plan.ts, readers.ts, repository.ts, errors.ts, index.ts}',
        'packages/tools/plan-readers/src/main.ts',
        'packages/tools/plan-readers/{package.json, project.json, tsconfig.json, tsconfig.lib.json}',
        'tools/project.json, tools/tsconfig.lib.json, pnpm-lock.yaml',
      ]),
      '### Readers\n',
      '- `packages/tools/repo-checks/test/tools-test-groups.spec.ts`: stays green — it reads `tools/project.json` and checks that each spec has one group',
      '- `packages/tools/repo-checks/test/tools-test-shards.spec.ts`: stays green — it reads the `test-*` targets and the CI shards',
      '- `packages/tools/repo-checks/test/nx-inputs.spec.ts`: stays green — the new `inputs` line follows the pattern of the same group',
      '- `tools/scripts/test/api-map-modules.spec.ts`: stays green — it reads `tools/tsconfig.lib.json` and the plan changes no compiler option',
      '',
    ].join('\n');
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(text)], root);
    expect(outcome.code).not.toBe(2);
  });

  it('[PLR-17] Given an entry that re-exports three files and 20 specs that import it, when the tool runs with --paths, then it prints the importers of the file and the two specs that name its export, not the other 18', async () => {
    const specs: Record<string, string> = {};
    for (let index = 1; index <= 20; index += 1) {
      const name = `packages/c/test/s${String(index).padStart(2, '0')}.spec.ts`;
      let used = 'nothing';
      if (index <= 2) used = 'oneValue';
      else if (index <= 10) used = 'twoValue';
      specs[name] = `import * as Pkg from '../src/index.ts';\nPkg.${used};\n`;
    }
    const root = repository({
      'packages/c/package.json': JSON.stringify({
        name: '@better-effect/c',
        exports: { '.': { '@better-effect/source': './src/index.ts' } },
      }),
      'packages/c/src/one.ts': 'export const oneValue = 1;\n',
      'packages/c/src/two.ts': 'export const twoValue = 2;\n',
      'packages/c/src/three.ts': 'export const threeValue = 3;\n',
      'packages/c/src/index.ts':
        "export { oneValue } from './one.ts';\nexport { twoValue } from './two.ts';\nexport { threeValue } from './three.ts';\n",
      ...specs,
    });
    const outcome = await outcomeOf(['--paths', 'packages/c/src/one.ts'], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, 'packages/c/src/index.ts')).toBe(true);
    expect(mentions(outcome, 'packages/c/test/s01.spec.ts')).toBe(true);
    expect(mentions(outcome, 'packages/c/test/s02.spec.ts')).toBe(true);
    for (let index = 3; index <= 20; index += 1) {
      const name = `packages/c/test/s${String(index).padStart(2, '0')}.spec.ts`;
      expect(mentions(outcome, name)).toBe(false);
    }
  });

  it('[PLR-18] Given a fixture repository with specs and source files, when readRepository builds the index, then words has one entry for each spec and none for another file, with the names used through a namespace import', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/test/space.spec.ts':
        "import * as Core from '../src/index.ts';\nCore.provide(value);\n",
    });
    const index = valueOf(await runOp(readRepository(root, diskSources(''))));
    expect([...index.words.keys()].toSorted()).toEqual([
      DIRECT_SPEC,
      'packages/a/test/space.spec.ts',
    ]);
    expect(index.words.has(CHANGED)).toBe(false);
    const words = index.words.get('packages/a/test/space.spec.ts');
    expect(words?.has('Core')).toBe(true);
    expect(words?.has('provide')).toBe(true);
  });

  it('[PLR-19] Given a RepositoryIndex built in the spec, when findReaders runs, then it reports a spec whose words hold an export of 4 or more characters and none of the others', () => {
    const importEdge = (from: string): RepositoryIndex['edges'][number] => ({
      from,
      to: 'src/index.ts',
      kind: 'import',
      specifier: '../src/index.ts',
    });
    const index: RepositoryIndex = {
      tracked: new Set([
        'src/a.ts',
        'src/index.ts',
        'test/one.spec.ts',
        'test/two.spec.ts',
        'test/three.spec.ts',
        'test/four.spec.ts',
      ]),
      edges: [
        { from: 'src/index.ts', to: 'src/a.ts', kind: 'reexport', specifier: './a.ts' },
        importEdge('test/one.spec.ts'),
        importEdge('test/two.spec.ts'),
        importEdge('test/three.spec.ts'),
        importEdge('test/four.spec.ts'),
      ],
      exports: new Map([['src/a.ts', ['allSettled', 'all', 'default']]]),
      words: new Map([
        ['test/one.spec.ts', new Set(['allSettled'])],
        ['test/two.spec.ts', new Set(['all', 'default'])],
        ['test/three.spec.ts', new Set(['other'])],
      ]),
      generated: [],
      entries: new Map(),
    };
    const specs = findReaders(['src/a.ts'], index).filter((reader) =>
      reader.path.endsWith('.spec.ts'),
    );
    expect(specs).toEqual([
      { path: 'test/one.spec.ts', reason: 'names allSettled (via src/index.ts)' },
    ]);
  });
});
