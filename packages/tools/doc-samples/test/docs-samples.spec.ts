import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { RULE_MESSAGES, checkDocSamples } from '../src/docs-samples.ts';
import type { SampleFinding, SampleRule } from '../src/docs-samples.ts';
import { SETTINGS, settingsFile } from './support/doc-sample-fixture.ts';

const SCRIPT = path.resolve(import.meta.dirname, '../src/docs-samples.ts');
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
  checkDocSamples(fixtureRoot(files), SETTINGS.check).findings;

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
  it('[DS-4169-1] a four-kind switch in a ts block is reported at its page line (invalid)', () => {
    expect(findingsOf({ [PAGE]: ['# Page', '', ...fenced('ts', SWITCH)] })).toEqual([
      finding(PAGE, 4, 'copied-result-switch'),
    ]);
    for (const fix of ['use()', 'unwrap()', 'toResponse']) {
      expect(RULE_MESSAGES['copied-result-switch']).toContain(fix);
    }
  });

  it('[DS-4169-2] a docs source file and a package README are read too (invalid)', () => {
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

  it('[DS-4169-3] three kinds and an if chain pass (valid)', () => {
    const lines = [
      ...SWITCH.filter((line) => !line.includes("'aborted'")),
      "if (outcome.kind === 'failure') report(outcome);",
    ];

    expect(findingsOf({ [PAGE]: fenced('ts', lines) })).toEqual([]);
  });

  it('[DS-4169-4] a switch inside a toResponse function or arrow is still a copy (invalid)', () => {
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
  it('[DS-4169-5] each call form with the placeholder name is reported (invalid)', () => {
    const pages = {
      quoted: fenced('ts', ["op('name')(body);"]),
      typed: fenced('ts', ['op<Spec>("name")(body);']),
      template: fenced('ts', ['op(`name`)(body);']),
      traced: fenced('ts', ["traced('name', load);"]),
    };

    expect(pageFindings(pages)).toEqual(
      expectedFindings({ quoted: 2, typed: 2, template: 2, traced: 2 }, 'placeholder-op-name'),
    );
    expect(RULE_MESSAGES['placeholder-op-name']).toContain('descriptive name');
  });

  it('[DS-4169-6] a real op name and other uses of "name" pass (valid)', () => {
    const root = fixtureRoot({
      [PAGE]: fenced('ts', [
        "op('loadUser')(body);",
        "z.discriminatedUnion('name', []);",
        "request.input('name', value);",
        "const label = 'name';",
      ]),
    });

    expect(checkDocSamples(root, SETTINGS.check)).toEqual({ checked: [PAGE], findings: [] });
  });
});

describe('docs sample check: what is read', () => {
  it('[DS-4169-7] prose, inline code, a table cell and a sh block are not samples (valid)', () => {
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

    expect(checkDocSamples(root, SETTINGS.check)).toEqual({ checked: [PAGE], findings: [] });
  });

  it('[DS-4169-8] an unclosed block with incomplete code is still reported (exceptional)', () => {
    expect(findingsOf({ [PAGE]: ['```ts', "const b = traced('name', op("] })).toEqual([
      finding(PAGE, 2, 'placeholder-op-name'),
    ]);
  });
});

describe('docs sample check: the command', () => {
  const git = (root: string, args: readonly string[]): void => {
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
  };
  const prepare = (root: string, committed: boolean): void => {
    git(root, ['init', '-q']);
    if (committed) git(root, ['add', '.']);
    git(root, ['commit', '-q', '--allow-empty', '-m', 'base']);
    git(root, ['add', '.']);
  };
  const execute = (
    args: readonly string[],
    cwd: string,
  ): { readonly code: number | null; readonly output: string } => {
    const child = spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
    return { code: child.status, output: `${child.stdout}${child.stderr}` };
  };
  const command = (root: string, committed = false) => {
    prepare(root, committed);
    return execute(['--config', settingsFile(), root, '--base', 'HEAD'], import.meta.dirname);
  };

  it(
    '[DS-4169-9] [regression] a finding in a file that is not touched is a warning and the exit code is 0 (valid)',
    () => {
      const result = command(fixtureRoot({ [PAGE]: fenced('ts', [CALL]) }), true);

      expect(result.output).toContain(`warning: ${PAGE}:2 placeholder-op-name`);
      expect(result.code).toBe(0);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DS-4169-10] [regression] a finding is printed with its place and fix, and the exit code is 1 (invalid)',
    () => {
      const result = command(fixtureRoot({ [PAGE]: fenced('ts', [CALL]) }));

      expect(result.output).toContain(
        `${PAGE}:2 placeholder-op-name: ${RULE_MESSAGES['placeholder-op-name']}`,
      );
      expect(result.output).toContain(
        'docs samples: 0 warnings in untouched files, 1 findings in touched files',
      );
      expect(result.code).toBe(1);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DS-4169-11] [regression] a clean root prints the number of checked files and exits 0 (valid)',
    () => {
      const result = command(fixtureRoot({ [PAGE]: ['# Page'], 'docs/sample.ts': ['export {};'] }));

      expect(result.output).toContain(
        'docs samples: 0 warnings in untouched files, 0 findings in touched files',
      );
      expect(result.code).toBe(0);
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DX-4076-4] [regression] without a root the command reads the current folder, with the globs of a relative --config (invalid)',
    () => {
      const check = { pages: ['guide/*.md'], sources: ['guide/*.ts'] };
      const root = fixtureRoot({
        'settings.json': [JSON.stringify({ ...SETTINGS, check })],
        'guide/page.md': fenced('ts', [CALL]),
        [PAGE]: fenced('ts', [CALL]),
      });
      prepare(root, false);
      const result = execute(['--config', 'settings.json', '--base', 'HEAD'], root);

      expect(result.output).toContain(
        `guide/page.md:2 placeholder-op-name: ${RULE_MESSAGES['placeholder-op-name']}`,
      );
      expect(result.output).toContain(
        'docs samples: 0 warnings in untouched files, 1 findings in touched files',
      );
      expect(result.code).toBe(1);
    },
    SPAWN_TIMEOUT_MS,
  );
});

describe('docs sample check: the parser of each language', () => {
  const assertion = ['const value = <number>input;', CALL];
  const element = ['const view = <div>hi</div>;', CALL];

  it('[DS-4169-12] the call after typed syntax is found in each source file and tag (invalid)', () => {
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

  it('[DS-4169-13] the call is found in every container that keeps the fence (invalid)', () => {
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

  it('[DS-4169-14] page b: the switch is found in a nested quote (invalid)', () => {
    const lines = [open, ...SWITCH, close].map((line) => `> > ${line}`);

    expect(findingsOf({ [PAGE]: lines })).toEqual([finding(PAGE, 2, 'copied-result-switch')]);
  });

  it('[DS-4169-15] text that a container end turns into prose gives no finding (valid)', () => {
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

describe('docs sample check: reference blocks', () => {
  it('[DOCI-16] acceptance DC-16: a ts reference block is skipped, and an ordinary block of the same page is still checked', () => {
    const lines = [
      '# Page',
      '',
      ...fenced('ts reference', [...SWITCH, CALL]),
      '',
      ...fenced('ts', [...SWITCH, CALL]),
      '',
      ...fenced('ts references', [...SWITCH, CALL]),
    ];

    expect(findingsOf({ [PAGE]: lines })).toEqual([
      finding(PAGE, 14, 'copied-result-switch'),
      finding(PAGE, 20, 'placeholder-op-name'),
      finding(PAGE, 24, 'copied-result-switch'),
      finding(PAGE, 30, 'placeholder-op-name'),
    ]);
  });
});
