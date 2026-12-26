import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { valueOf } from '@better-effect/tools-test-support/results';
import {
  findReaders,
  parsePlan,
  PlanReadersError,
  readRepository,
  renderReport,
  run,
} from '../src/index.ts';
import type { Outcome, RepositoryIndex, Sources } from '../src/index.ts';

const GUIDE = 'docs/plan-guide.md';
const FIX =
  'Fix: add a file block for each, or one line in "Readers" that says why it stays green.';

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
  return valueOf(await runOp(run(['--guide', GUIDE, ...args, '--root', root], diskSources(issue))));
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
  it('[PLR-01] a spec that imports a changed file and is not in the plan is reported with the import', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([CHANGED]))], root);
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some(
        (line) => line.includes(DIRECT_SPEC) && line.includes('imports ../src/changed.ts'),
      ),
    ).toBe(true);
  });

  it('[PLR-02] a reader named on a stays green line is not reported', async () => {
    const root = repository(baseFiles());
    const text = planText(
      [CHANGED, INDEX],
      [`- \`${DIRECT_SPEC}\`: stays green — it reads alpha and nothing that changes`],
    );
    const outcome = await outcomeOf(['--plan', planFile(text)], root);
    expect(mentions(outcome, DIRECT_SPEC)).toBe(false);
    expect(outcome.code).toBe(0);
  });

  it('[PLR-03] a tsconfig whose include names the changed file is reported, and one that excludes it is not', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/tsconfig.lib.json': JSON.stringify({ include: ['src/**/*.ts'] }),
      'packages/a/tsconfig.spec.json': JSON.stringify({
        include: ['src/**/*.ts'],
        exclude: ['src/changed.ts'],
      }),
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      '  packages/a/tsconfig.lib.json (names packages/a/src/**/*.ts)',
    );
    expect(mentions(outcome, 'packages/a/tsconfig.spec.json')).toBe(false);
  });

  it('[PLR-04] a plan that lists every reader exits 0 and prints one line', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(
      ['--plan', planFile(planText([CHANGED, INDEX, DIRECT_SPEC]))],
      root,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toEqual([
      'plan-readers: the plan lists every reader of 3 changed files.',
    ]);
  });

  it('[PLR-05] the report has the count line, the Fix line, a line for each reader and the Guide line', () => {
    const lines = renderReport(
      [CHANGED],
      [
        { path: DIRECT_SPEC, reason: 'imports ../src/changed.ts' },
        { path: INDEX, reason: 're-exports ./changed.ts' },
      ],
      GUIDE,
    );
    expect(lines).toEqual([
      'plan-readers: packages/a/src/changed.ts has 2 readers that the plan does not list.',
      FIX,
      '  packages/a/src/index.ts (re-exports ./changed.ts)',
      '  packages/a/test/direct.spec.ts (imports ../src/changed.ts)',
      `Guide: ${GUIDE}`,
    ]);
    const several = renderReport(
      [CHANGED, INDEX],
      [{ path: DIRECT_SPEC, reason: 'imports ../src/changed.ts' }],
      GUIDE,
    );
    expect(several[0]).toBe(
      'plan-readers: 2 changed files have 1 reader that the plan does not list.',
    );
  });

  it('[PLR-06] a project.json that names the changed file is reported', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/project.json': JSON.stringify({
        targets: { run: { options: { command: 'node {projectRoot}/src/changed.ts' } } },
      }),
    });
    const outcome = await outcomeOf(['--paths', CHANGED], root);
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain('  packages/a/project.json (names packages/a/src/changed.ts)');
  });

  it('[PLR-07] only the generated files whose generator reads the changed file are reported', async () => {
    const root = repository({
      ...baseFiles(),
      '.gitattributes': [
        'packages/*/etc/*.api.md linguist-generated=true generator=nx:api-report-write',
        'packages/*/docs/*.md linguist-generated=true generator=nx:doc-pages',
        'packages/a/gen/** linguist-generated=true generator=script:package.json:gen:out',
        'packages/a/gen2/** linguist-generated=true generator=script:package.json:gen:other',
        'packages/a/gen3/** linguist-generated=true generator=nx:gen-three',
        '',
      ].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        scripts: {
          'gen:out': 'node packages/a/scripts/gen.ts',
          'gen:other': 'node packages/a/scripts/other.ts',
        },
      }),
      'packages/a/project.json': JSON.stringify({
        targets: { 'gen-three': { options: { command: 'node packages/a/scripts/three.ts' } } },
      }),
      'packages/a/src/lonely.ts': 'export const lonely = 1;\n',
      'packages/a/scripts/gen.ts': "import { alpha } from '../src/changed.ts';\nalpha;\n",
      'packages/a/scripts/other.ts': 'export const other = 1;\n',
      'packages/a/scripts/three.ts': "import { lonely } from '../src/lonely.ts';\nlonely;\n",
      'packages/a/etc/a.api.md': 'report\n',
      'packages/a/docs/alpha.md': 'page\n',
      'packages/a/docs/provide-value.md': 'page\n',
      'packages/a/docs/hidden.md': 'page\n',
      'packages/a/docs/unrelated.md': 'page\n',
      'packages/a/gen/out.md': 'out\n',
      'packages/a/gen2/out.md': 'out\n',
      'packages/a/gen3/out.md': 'out\n',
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
    expect(mentions(outcome, 'packages/a/gen3/**')).toBe(false);
    expect(mentions(outcome, 'packages/b/etc/b.api.md')).toBe(false);
    expect(mentions(outcome, 'packages/b/docs/bee.md')).toBe(false);

    const unreached = await outcomeOf(['--paths', 'packages/a/src/lonely.ts'], root);
    expect(mentions(unreached, 'packages/a/etc/a.api.md')).toBe(false);
    expect(unreached.lines).toContain('  packages/a/gen3/** (generated by nx:gen-three, 1 file)');

    const script = await outcomeOf(['--paths', 'packages/a/scripts/gen.ts'], root);
    expect(mentions(script, 'packages/a/gen/**')).toBe(true);
    expect(mentions(script, 'packages/a/gen2/**')).toBe(false);
  });

  it('[PLR-08] through a re-export chain with a cycle, only the spec that names an export is reported', async () => {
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

  it('[PLR-09] a reader that the plan lists as a file of its own is not reported', async () => {
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([CHANGED, DIRECT_SPEC]))], root);
    expect(outcome.code).toBe(1);
    expect(mentions(outcome, DIRECT_SPEC)).toBe(false);
    expect(mentions(outcome, INDEX)).toBe(true);
  });

  it('[PLR-10] a bad or repeated option, no guide, a missing plan or an unreadable path exits 2 with the usage', async () => {
    const root = repository(baseFiles());
    const missingPlan = path.join(tempFolder(), 'absent.md');
    const badOption = await outcomeOf(['--bogus', 'value'], root);
    const repeated = await outcomeOf(['--paths', CHANGED, '--paths', CHANGED], root);
    const noInput = await outcomeOf([], root);
    const noFile = await outcomeOf(['--plan', missingPlan], root);
    const untracked = await outcomeOf(['--paths', 'packages/a/src/never-added.ts'], root);
    const noGuide = valueOf(
      await runOp(run(['--paths', CHANGED, '--root', root], diskSources(''))),
    );
    for (const outcome of [badOption, repeated, noInput, noFile, untracked, noGuide]) {
      expect(outcome.code).toBe(2);
      expect(outcome.lines.join('\n')).toContain('usage');
    }
  });

  it('[PLR-13] each kind of heading gives its paths', () => {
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
      ['packages/core/src/provide.ts:12', ['packages/core/src/provide.ts']],
      [
        'packages/core/src/provide.ts:12-20, all.ts:3 (edit)',
        ['packages/core/src/provide.ts', 'packages/core/src/all.ts'],
      ],
      [
        'packages/core/src/provide.ts (edit), packages/core/src/all.ts (edit)',
        ['packages/core/src/provide.ts', 'packages/core/src/all.ts'],
      ],
      [
        'packages/core/src/provide.ts (edit (small)), packages/core/src/all.ts',
        ['packages/core/src/provide.ts', 'packages/core/src/all.ts'],
      ],
      [
        'packages/a/{src,test}/{one,two}.ts',
        [
          'packages/a/src/one.ts',
          'packages/a/src/two.ts',
          'packages/a/test/one.ts',
          'packages/a/test/two.ts',
        ],
      ],
    ];
    for (const [heading, expected] of rows) {
      const plan = parsePlan(planText([heading]), tracked);
      expect(plan.listed.toSorted()).toEqual(expected.toSorted());
      expect(plan.unparsed).toEqual([]);
    }
  });

  it('[PLR-14] a heading in words is ignored, an open group is unparsed and exits 1, and a fifth group in one path is unparsed', async () => {
    const ignored = parsePlan(planText(['RED', 'Readers', 'The plan in words']), new Set());
    expect(ignored.listed).toEqual([]);
    expect(ignored.unparsed).toEqual([]);
    const open = 'packages/a/src/{one.ts, two.ts';
    const plan = parsePlan(planText([open]), new Set());
    expect(plan.unparsed).toEqual([open]);
    const deep = 'packages/a/{a,b}/{a,b}/{a,b}/{a,b}/{a,b}.ts';
    expect(parsePlan(planText([deep]), new Set()).unparsed).toEqual([deep]);
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(planText([open]))], root);
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toEqual([
      `unparsed heading: ${open}`,
      'Fix: write each path of the heading in full, and close each "{".',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PLR-15] a Readers item with a path and more text is a reader that stays green', () => {
    const text = [
      planText(['packages/a/src/changed.ts']),
      '### 🔎 Readers\n',
      '- `packages/a/test/one.spec.ts`: stays green — reads alpha only',
      '- packages/a/test/two.spec.ts keeps passing',
      '- `packages/a/test/three.spec.ts`',
      '- packages/a/test/four.spec.ts',
      '- packages/a/test/glob/*.spec.ts: all of them stay green',
      '- `packages/a/test/five.spec.ts:12`: stays green — reads alpha only',
      '- packages/a/test/six.spec.ts:3-9: keeps passing',
      '',
    ].join('\n');
    const plan = parsePlan(text, new Set());
    expect(plan.staysGreen.toSorted()).toEqual([
      'packages/a/test/five.spec.ts',
      'packages/a/test/glob/*.spec.ts',
      'packages/a/test/one.spec.ts',
      'packages/a/test/six.spec.ts',
      'packages/a/test/two.spec.ts',
    ]);
  });

  it('[PLR-16] the plan text of this issue does not exit 2', async () => {
    const text = planText(
      [
        'tools/scripts/test/plan-readers.spec.ts',
        'packages/tools/plan-readers/src/{plan-readers.ts, plan.ts, readers.ts, repository.ts, errors.ts, index.ts}',
        'packages/tools/plan-readers/src/main.ts',
        'packages/tools/plan-readers/{package.json, project.json, tsconfig.json, tsconfig.lib.json}',
        'tools/project.json, tools/tsconfig.lib.json, pnpm-lock.yaml',
        '`.oxlintrc.json`',
      ],
      [
        '- `packages/tools/repo-checks/test/tools-test-groups.spec.ts`: stays green — it reads `tools/project.json` and checks that each spec has one group ([TG-01] … [TG-12]); the spec has the group entry and no other group matches it.',
        '- `packages/tools/repo-checks/test/tools-test-shards.spec.ts`: stays green — it reads the `test-*` targets and the CI shards ([TS-01] … [TS-06]); the filter adds no target.',
        '- `packages/tools/repo-checks/test/nx-inputs.spec.ts`: stays green — the `inputs` line follows the pattern of `{projectRoot}/scripts/test/plan-base-check*` in the same group, and no other input covers it.',
        '- `packages/tools/repo-checks/test/lint-tools.spec.ts`: stays green — it reads the `lint` target of every `project.json` ([LT-02]); this plan changes only the `run` target of the package.',
        '- `tools/scripts/test/entry-package.spec.ts`: stays green — it reads `tools/tsconfig.lib.json` and checks only that the reference of the `entry` package is there ([TEP-04]).',
        '- `packages/tools/repo-checks/test/lint-config/repo-config-resolved.spec.ts`: stays green — [RC-23] compares the resolved rules with the generator; RED regenerates `.oxlintrc.json`.',
        '- `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts`: stays green — [RC-09] compares the checked-in config with the generator, and [LC-02] reads the workspace; RED regenerates the file.',
        '- `packages/tools/repo-checks/test/lint-config/root-coverage.spec.ts`: stays green — [RCV-08] compares the committed config with the rendered config; RED regenerates the file.',
        '- `packages/tools/repo-checks/test/*.spec.ts` and `tools/scripts/test/*.spec.ts`: the other specs that read `tools/project.json` stay green — each one reads a target of its own (such as `boundaries`, `jscpd`, `llms`, `pack`), and the plan changes only `test-pr-process`.',
      ],
    );
    const root = repository(baseFiles());
    const outcome = await outcomeOf(['--plan', planFile(text)], root);
    expect(outcome.code).not.toBe(2);
  });

  it('[PLR-17] of 20 specs on an entry, only the two that name an export of the changed file are reported', async () => {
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
    expect(outcome.lines).toEqual([
      'plan-readers: packages/c/src/one.ts has 3 readers that the plan does not list.',
      FIX,
      '  packages/c/src/index.ts (re-exports ./one.ts)',
      '  packages/c/test/s01.spec.ts (names oneValue (via packages/c/src/index.ts))',
      '  packages/c/test/s02.spec.ts (names oneValue (via packages/c/src/index.ts))',
      `Guide: ${GUIDE}`,
    ]);
  });

  it('[PLR-18] the index holds the words of each spec file and of no other file', async () => {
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

  it('[PLR-19] findReaders reports a spec only for an export of 4 or more characters', () => {
    const importEdge = (from: string): RepositoryIndex['edges'][number] => ({
      from,
      to: 'src/index.ts',
      kind: 'import',
      specifier: '../src/index.ts',
      bindings: [],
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
        {
          from: 'src/index.ts',
          to: 'src/a.ts',
          kind: 'reexport',
          specifier: './a.ts',
          bindings: [],
        },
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
      configs: [],
      generated: [],
      entries: new Map(),
      mentions: new Map(),
    };
    const specs = findReaders(['src/a.ts'], index).filter((reader) =>
      reader.path.endsWith('.spec.ts'),
    );
    expect(specs).toEqual([
      { path: 'test/one.spec.ts', reason: 'names allSettled (via src/index.ts)' },
    ]);
  });

  it('[PLR-20] the index holds the names of each config and the scripts of each generator', async () => {
    const root = repository({
      ...baseFiles(),
      '.gitattributes': [
        '/packages/a/gen3/** linguist-generated=true generator=nx:gen-three',
        'packages/a/gen4/** linguist-generated=true generator=script:package.json:gen:chain',
        '',
      ].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        scripts: { 'gen:chain': 'nx run a-tool:gen-three' },
      }),
      'packages/a/project.json': JSON.stringify({
        name: 'a-tool',
        targets: {
          run: {
            inputs: ['{projectRoot}/src/**/*'],
            options: { command: 'node {projectRoot}/src/changed.ts' },
          },
          'gen-three': { options: { commands: ['node packages/a/scripts/three.ts'] } },
        },
      }),
      'packages/a/tsconfig.lib.json': JSON.stringify({
        include: ['src/**/*.ts'],
        exclude: ['src/skip/**'],
      }),
      'packages/a/scripts/three.ts': 'export const three = 3;\n',
    });
    const index = valueOf(await runOp(readRepository(root, diskSources(''))));
    expect(index.configs).toEqual([
      {
        path: 'packages/a/project.json',
        names: ['packages/a/scripts/three.ts', 'packages/a/src/changed.ts'],
        excludes: [],
      },
      {
        path: 'packages/a/tsconfig.lib.json',
        names: ['packages/a/src/**/*.ts'],
        excludes: ['packages/a/src/skip/**'],
      },
    ]);
    expect(index.generated).toEqual([
      {
        pattern: 'packages/a/gen3/**',
        generator: 'nx:gen-three',
        scripts: ['packages/a/scripts/three.ts'],
      },
      {
        pattern: 'packages/a/gen4/**',
        generator: 'script:package.json:gen:chain',
        scripts: ['packages/a/scripts/three.ts'],
      },
    ]);
  });

  it('[PLR-21] a line suffix on a heading or a file line gives the report of the plain path', async () => {
    const root = repository(baseFiles());
    const plain = await outcomeOf(['--plan', planFile(planText([CHANGED]))], root);
    expect(plain.code).toBe(1);
    expect(mentions(plain, DIRECT_SPEC)).toBe(true);
    for (const suffix of [':12', ':12-20']) {
      const heading = planText([`${CHANGED}${suffix}`]);
      const fileLine = `${planText([])}\n- [ ] \`${CHANGED}${suffix}\`\n`;
      expect(await outcomeOf(['--plan', planFile(heading)], root)).toEqual(plain);
      expect(await outcomeOf(['--plan', planFile(fileLine)], root)).toEqual(plain);
    }
  });

  it('[PLR-22] a deeper or numbered heading, and a longer Readers title, are read, and words with a slash are no file', () => {
    const text = [
      '## How',
      '#### 1. `packages/a/src/changed.ts` (edit, GREEN)',
      '##### packages/a/src/other.ts (new)',
      '#### Before/after',
      '### Readers that stay green',
      '- `packages/a/test/direct.spec.ts` reads one export.',
    ].join('\n');
    expect(parsePlan(text, new Set())).toStrictEqual({
      listed: [CHANGED, 'packages/a/src/other.ts'],
      staysGreen: [DIRECT_SPEC],
      unparsed: [],
    });
  });

  it('[PLR-23] a file of another package that re-exports the entry is a reader of a file behind that entry', async () => {
    const root = repository({
      ...baseFiles(),
      'packages/a/src/index.ts': "export { provide } from './changed.ts';\n",
      'packages/a/package.json':
        '{"name":"@x/a","exports":{".":{"@better-effect/source":"./src/index.ts"}}}',
      'packages/kit/src/a.ts': "export { provide } from '@x/a';\n",
    });
    const index = valueOf(await runOp(readRepository(root, diskSources(''))));
    expect(findReaders([CHANGED], index)).toContainEqual({
      path: 'packages/kit/src/a.ts',
      reason: 're-exports packages/a/src/index.ts: a new export needs its line',
    });
  });

  it('[PLR-24] a spec, a script or a tool config that holds the path or its nearest folder as text is a reader, and a source file is not', async () => {
    const root = repository({
      ...baseFiles(),
      'docs/page.md': 'text\n',
      'tools/scripts/render.ts': "export const page = 'docs/page.md';\n",
      'packages/a/test/scan.spec.ts': "const folder = '../src/';\nread(folder);\n",
      'packages/a/src/names.ts': "export const own = 'docs/page.md';\n",
      'tools/config/pages/pages.json': '{"pages":["docs/page.md","not a/path here"]}\n',
    });
    const index = valueOf(await runOp(readRepository(root, diskSources(''))));
    expect(findReaders(['docs/page.md'], index)).toEqual([
      { path: 'tools/config/pages/pages.json', reason: 'holds this path as text' },
      { path: 'tools/scripts/render.ts', reason: 'holds this path as text' },
    ]);
    expect(findReaders([CHANGED], index)).toContainEqual({
      path: 'packages/a/test/scan.spec.ts',
      reason: 'holds the folder packages/a/src as text',
    });
  });
});
