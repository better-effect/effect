import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { FULL_SWITCH_ALLOWANCES, RULE_MESSAGES, checkDocSamples } from '../docs-samples.ts';
import type { SampleFinding, SampleRule } from '../docs-samples.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.resolve(import.meta.dirname, '../docs-samples.ts');
const SPAWN_TIMEOUT_MS = 60_000;
const PAGE = 'docs/page.md';
const CALL = "const job = op('name')(body);";
const SWITCH: readonly string[] = [
  'switch (outcome.kind) {',
  "  case 'ok': break;",
  "  case 'failure': break;",
  "  case 'defect': break;",
  "  case 'aborted': break;",
  '}',
];

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixtureRoot(files: Readonly<Record<string, readonly string[]>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-samples-'));
  roots.push(root);
  for (const [file, lines] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${lines.join('\n')}\n`);
  }
  return root;
}

const fenced = (tag: string, lines: readonly string[]): readonly string[] => [
  `\`\`\`${tag}`,
  ...lines,
  '```',
];

const finding = (file: string, line: number, rule: SampleRule): SampleFinding => ({
  file,
  line,
  rule,
});

const findingsOf = (files: Readonly<Record<string, readonly string[]>>): readonly SampleFinding[] =>
  checkDocSamples(fixtureRoot(files)).findings;

const pageFindings = (
  pages: Readonly<Record<string, readonly string[]>>,
): Readonly<Record<string, readonly SampleFinding[]>> =>
  Object.fromEntries(
    Object.entries(pages).map(([label, lines]) => [label, findingsOf({ [PAGE]: lines })]),
  );

const expectedFindings = (
  lines: Readonly<Record<string, number>>,
  rule: SampleRule,
): Readonly<Record<string, readonly SampleFinding[]>> =>
  Object.fromEntries(
    Object.entries(lines).map(([label, line]) => [label, [finding(PAGE, line, rule)]]),
  );

describe('docs sample check: the four-kind result switch', () => {
  it('[DS-01] a four-kind switch in a ts block is reported at its page line (invalid)', () => {
    expect(findingsOf({ [PAGE]: ['# Page', '', ...fenced('ts', SWITCH)] })).toEqual([
      finding(PAGE, 4, 'copied-result-switch'),
    ]);
    for (const fix of ['use()', 'unwrap()', 'toResponse']) {
      expect(RULE_MESSAGES['copied-result-switch']).toContain(fix);
    }
  });

  it('[DS-02] a docs source file and a package README are read too (invalid)', () => {
    expect(
      findingsOf({
        'docs/sample.ts': SWITCH,
        'packages/demo/README.md': fenced('ts', SWITCH),
      }),
    ).toEqual([
      finding('docs/sample.ts', 1, 'copied-result-switch'),
      finding('packages/demo/README.md', 2, 'copied-result-switch'),
    ]);
  });

  it('[DS-05] three kinds and an if chain pass (valid)', () => {
    const lines = [
      ...SWITCH.filter((line) => !line.includes("'aborted'")),
      "if (outcome.kind === 'failure') report(outcome);",
    ];

    expect(findingsOf({ [PAGE]: fenced('ts', lines) })).toEqual([]);
  });

  it('[DS-05] a switch inside a toResponse function or arrow is still a copy (invalid)', () => {
    const pages = {
      declared: fenced('ts', ['function toResponse(outcome) {', ...SWITCH, '}']),
      arrow: fenced('ts', ['const toResponse = (outcome) => {', ...SWITCH, '};']),
    };

    expect(pageFindings(pages)).toEqual(
      expectedFindings({ declared: 3, arrow: 3 }, 'copied-result-switch'),
    );
  });
});

describe('docs sample check: the placeholder op name', () => {
  it('[DS-03] each call form with the placeholder name is reported (invalid)', () => {
    const pages = {
      quoted: fenced('ts', ["op('name')(body);"]),
      typed: fenced('ts', ['op<Spec>("name")(body);']),
      template: fenced('ts', ['op(`name`)(body);']),
      withSpan: fenced('ts', ["withSpan('name', load);"]),
    };

    expect(pageFindings(pages)).toEqual(
      expectedFindings({ quoted: 2, typed: 2, template: 2, withSpan: 2 }, 'placeholder-op-name'),
    );
    expect(RULE_MESSAGES['placeholder-op-name']).toContain('descriptive name');
  });

  it('[DS-04] a real op name and other uses of "name" pass (valid)', () => {
    const root = fixtureRoot({
      [PAGE]: fenced('ts', [
        "op('loadUser')(body);",
        "z.discriminatedUnion('name', []);",
        "request.input('name', value);",
        "const label = 'name';",
      ]),
    });

    expect(checkDocSamples(root)).toEqual({ checked: [PAGE], findings: [] });
  });
});

describe('docs sample check: what is read', () => {
  it('[DS-06] prose, inline code, a table cell and a sh block are not samples (valid)', () => {
    const inline = "`op('name')` and `switch (outcome.kind)`";
    const root = fixtureRoot({
      [PAGE]: [
        CALL,
        '',
        `Write ${inline} here.`,
        '',
        '| shape |',
        '| --- |',
        `| ${inline} |`,
        '',
        ...fenced('sh', [CALL, ...SWITCH]),
      ],
    });

    expect(checkDocSamples(root)).toEqual({ checked: [PAGE], findings: [] });
  });

  it('[DS-07] the folders written from Drive are not read (valid)', () => {
    const bad = fenced('ts', [CALL, ...SWITCH]);
    const root = fixtureRoot({
      'docs/architecture/page.md': bad,
      'docs/migration/exports/page.md': bad,
      'docs/migration/exports/sample.ts': [CALL],
      [PAGE]: ['# Page'],
    });

    expect(checkDocSamples(root)).toEqual({ checked: [PAGE], findings: [] });
  });

  it('[DS-08] an unclosed block with incomplete code is still reported (exceptional)', () => {
    expect(findingsOf({ [PAGE]: ['```ts', "const b = withSpan('name', op("] })).toEqual([
      finding(PAGE, 2, 'placeholder-op-name'),
    ]);
  });

  it('[DS-09] the docs and READMEs of this repository have no finding (valid)', () => {
    const report = checkDocSamples(REPO_ROOT);

    expect(report.findings).toEqual([]);
    expect(report.checked).toEqual(
      expect.arrayContaining([
        'docs/migration/effect-to-better-effect.md',
        'docs/migration/examples/runners/after.ts',
      ]),
    );
  });
});

describe('docs sample check: where a full switch may stay', () => {
  it('[DS-13] a listed page may hold its allowed switches and no more (invalid)', () => {
    const [listed = ''] = FULL_SWITCH_ALLOWANCES.keys();
    const once = fenced('ts', SWITCH);

    expect(findingsOf({ [listed]: once })).toEqual([]);
    expect(findingsOf({ [listed]: [...once, ...once] })).toEqual([
      finding(listed, 10, 'copied-result-switch'),
    ]);
  });

  it('[DS-14] a spec file may switch over all kinds but not use the placeholder name (invalid)', () => {
    const spec = 'docs/specs/api-sources/sample.ts';

    expect(checkDocSamples(fixtureRoot({ [spec]: [...SWITCH, CALL] }))).toEqual({
      checked: [spec],
      findings: [finding(spec, 7, 'placeholder-op-name')],
    });
  });

  it('[DS-15] each allowance equals the number of switches its page holds today (valid)', () => {
    const held = [...FULL_SWITCH_ALLOWANCES.keys()].map((listed) => {
      const text = readFileSync(path.join(REPO_ROOT, listed), 'utf8');
      const found = findingsOf({ [PAGE]: text.split('\n') });
      return [listed, found.filter(({ rule }) => rule === 'copied-result-switch').length];
    });

    expect(held).toEqual([...FULL_SWITCH_ALLOWANCES]);
    expect([...FULL_SWITCH_ALLOWANCES]).toEqual([
      ['docs/conversion/C07-effect-ai-01.md', 1],
      ['docs/conversion/P01-docs-v4.md', 1],
    ]);
  });
});

describe('docs sample check: the command', () => {
  const command = (root: string): { readonly code: number | null; readonly output: string } => {
    const child = spawnSync(execPath, [SCRIPT, root], { encoding: 'utf8' });
    return { code: child.status, output: `${child.stdout}${child.stderr}` };
  };

  it(
    '[DS-10] a finding is printed with its place and fix, and the exit code is 1 (invalid)',
    () => {
      const result = command(fixtureRoot({ [PAGE]: fenced('ts', [CALL]) }));

      expect(result.output).toContain(
        `${PAGE}:2 placeholder-op-name: ${RULE_MESSAGES['placeholder-op-name']}`,
      );
      expect(result.output).toContain('docs samples: 1 findings in 1 files');
      expect(result.code).toBe(1);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DS-10] a clean root prints the number of checked files and exits 0 (valid)',
    () => {
      const result = command(fixtureRoot({ [PAGE]: ['# Page'], 'docs/sample.ts': ['export {};'] }));

      expect(result.output).toContain('docs samples: 0 findings in 2 files');
      expect(result.code).toBe(0);
    },
    SPAWN_TIMEOUT_MS,
  );
});

describe('docs sample check: the parser of each language', () => {
  const assertion = ['const value = <number>input;', CALL];
  const element = ['const view = <div>hi</div>;', CALL];

  it('[DS-11] the call after typed syntax is found in each source file and tag (invalid)', () => {
    const sources = { 'docs/sample.ts': assertion, 'docs/view.tsx': element };
    const pages = {
      ts: fenced('ts', assertion),
      typescript: fenced('typescript', assertion),
      mts: fenced('mts', assertion),
      tsx: fenced('tsx', element),
      jsx: fenced('jsx', element),
      js: fenced('js', element),
      javascript: fenced('javascript', element),
      mjs: fenced('mjs', element),
    };

    expect(findingsOf(sources)).toEqual([
      finding('docs/sample.ts', 2, 'placeholder-op-name'),
      finding('docs/view.tsx', 2, 'placeholder-op-name'),
    ]);
    expect(pageFindings(pages)).toEqual(
      expectedFindings(
        { ts: 3, typescript: 3, mts: 3, tsx: 3, jsx: 3, js: 3, javascript: 3, mjs: 3 },
        'placeholder-op-name',
      ),
    );
  });
});

describe('docs sample check: fences inside Markdown containers', () => {
  const open = '```ts';
  const close = '```';
  const nested = ['- outer', '  - inner', ''];
  const quoted = ['> - outer', '>   - inner', '>'];
  const lazy = ['> - item', '> continuation', '>'];

  it('[DS-12] the call is found in every container that keeps the fence (invalid)', () => {
    const pages = {
      a: ['> ```ts', `> ${CALL}`, '> ```'],
      c: ['- item', '', '  > ```ts', `  > ${CALL}`, '  > ```'],
      d: ['- > ```ts', `  > ${CALL}`, '  > ```'],
      e: ['> - ```ts', `>   ${CALL}`, '>   ```'],
      f: ['1. > ```ts', `   > ${CALL}`, '   > ```'],
      g: ['- ```ts', `  ${CALL}`, '  ```'],
      h: ['-\t> ```ts', `\t> ${CALL}`, '\t> ```'],
      i: ['- ```ts', '  const a = 1;', '', `  ${CALL}`, '  ```'],
      j: ['> ```ts', '>', `> ${CALL}`, '> ```'],
      k: ['- - ```ts', `    ${CALL}`, '    ```'],
      l: ['>```ts', `>${CALL}`, '>```'],
      m: [...nested, `    ${open}`, `    ${CALL}`, `    ${close}`],
      v: [...nested, '- sibling', '', `  ${open}`, `  ${CALL}`, `  ${close}`],
      w: ['- item', '', open, CALL, close],
      y: [...quoted, `>     ${open}`, `>     ${CALL}`, '>     ```'],
      aa: [...lazy, `>   ${open}`, '>   const a = 1;', `>   ${CALL}`, '>   ```'],
      ac: ['<details>', '', open, CALL, close, '', '</details>'],
    };
    const lines = {
      a: 2,
      c: 4,
      d: 2,
      e: 2,
      f: 2,
      g: 2,
      h: 2,
      i: 4,
      j: 3,
      k: 2,
      l: 2,
      m: 5,
      v: 7,
      w: 4,
      y: 5,
      aa: 6,
      ac: 4,
    };

    expect(pageFindings(pages)).toEqual(expectedFindings(lines, 'placeholder-op-name'));
  });

  it('[DS-12] page b: the switch is found in a nested quote (invalid)', () => {
    const lines = [open, ...SWITCH, close].map((line) => `> > ${line}`);

    expect(findingsOf({ [PAGE]: lines })).toEqual([finding(PAGE, 2, 'copied-result-switch')]);
  });

  it('[DS-12] text that a container end turns into prose gives no finding (valid)', () => {
    const pages = {
      n: ['> ```sh', "> op('name')", '> ```'],
      o: [`> ${CALL} and switch (outcome.kind) over ok, failure, defect, aborted`],
      p: ['> ```ts', '> const a = 1;', CALL],
      q: ['> ```ts', '', `> ${CALL}`],
      r: ['- > ```ts', '', `  > ${CALL}`],
      s: ['- ```ts', ` ${CALL}`],
      t: ['-     ```ts', `      ${CALL}`, '      ```'],
      u: [...nested, `    ${open}`, '    const a = 1;', `  ${CALL}`],
      x: [...quoted, `>     ${open}`, '>     const a = 1;', `>   ${CALL}`],
      z: [...lazy, `>   ${open}`, '>   const a = 1;', `> ${CALL}`],
      ab: ['<details>', open, CALL, close, '</details>'],
    };

    expect(pageFindings(pages)).toEqual(
      Object.fromEntries(Object.keys(pages).map((label) => [label, []])),
    );
  });
});
