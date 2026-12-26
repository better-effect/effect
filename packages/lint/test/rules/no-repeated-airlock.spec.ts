import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { createNoRepeatedAirlockRule } from '../../src/rules/no-repeated-airlock.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';
import { acceptsOptions } from '../support/options.ts';
import { lintWith } from '../support/parse.ts';
import { lintSources, programOfFiles, writeSource } from '../support/programs.ts';

const RULE_NAME = 'no-repeated-airlock';
const FIRST = 'src/airlocks/first.ts';
const SECOND = 'src/airlocks/second.ts';
const THIRD = 'src/airlocks/third.ts';
const OUTSIDE = 'src/outside.ts';
const READ = "readFileSync(file, 'utf8')";
const READ_KEY = "fs.readFileSync(·, 'utf8')";

const lines = (...rows: readonly string[]): string => rows.join('\n');

const IMPORTS = lines(
  "import { airlock, airlockSync, run, settleSync } from '@better-effect/core';",
  "import { execFileSync } from 'node:child_process';",
  "import { readFileSync } from 'node:fs';",
  "const toFailure = (): string => 'failed';",
);

const moduleOf = (...rows: readonly string[]): string => lines(IMPORTS, ...rows);

const wrapper = (name: string, call: string, params = 'file, input, args'): string =>
  `export function ${name}(${params}) { return airlockSync(() => ${call}, toFailure); }`;

const found = (fn: string, call: string, other: string = FIRST): string =>
  `The function \`${fn}\` wraps \`${call}\`, and the border file \`${other}\` already has a wrapper for the same call. Fix: import the wrapper from \`${other}\` and delete \`${fn}\`; when this package cannot import that file, move the wrapper into a package that both can import`;

const messagesIn = (
  rule: YagniRule,
  code: string,
  filename: string,
  options: unknown[] = [],
): readonly string[] => lintWith(rule, code, options, filename).map(({ message }) => message);

const pairOf = (firstCall: string, secondCall: string): readonly string[] => {
  const rule = createNoRepeatedAirlockRule();
  return [
    ...messagesIn(rule, moduleOf(wrapper('one', firstCall)), FIRST),
    ...messagesIn(rule, moduleOf(wrapper('two', secondCall)), SECOND),
  ];
};

describe('no-repeated-airlock across border files', () => {
  it('[NRA-01] the second border file that wraps the same call is reported at the function name, with the call and the first file', () => {
    const rule = createNoRepeatedAirlockRule();

    expect(messagesIn(rule, moduleOf(wrapper('readText', READ)), FIRST)).toStrictEqual([]);
    const second = lintWith(rule, lines(IMPORTS, wrapper('readAgain', READ)), [], SECOND);
    expect(second.map(({ message, line, column }) => [message, line, column])).toStrictEqual([
      [found('readAgain', READ_KEY), 5, 17],
    ]);
    expect(messagesIn(rule, moduleOf(wrapper('readMore', READ)), THIRD)).toStrictEqual([
      found('readMore', READ_KEY),
    ]);
  });

  it('[NRA-02] settleSync, an airlock applied to the callback, a door, run of a door, a local helper, a body with no return, a type cast and a default or namespace import give the key of airlockSync', () => {
    const rule = createNoRepeatedAirlockRule();
    const door = 'const door = airlock({ classify: toFailure });';
    const forms: readonly (readonly [string, string])[] = [
      ['settled', `export const settled = (file) => settleSync(() => ${READ});`],
      [
        'applied',
        `export const applied = (file) => airlock({ classify: toFailure })(() => ${READ});`,
      ],
      ['doored', lines(door, `export const doored = (file) => door(() => ${READ});`)],
      ['ran', lines(door, `export const ran = (file) => run(door(() => ${READ}));`)],
      [
        'helped',
        lines(
          'function attempt(work) { return airlockSync(work, toFailure); }',
          `export async function helped(file) { return await attempt(() => ${READ}); }`,
        ),
      ],
      ['stated', `export function stated(file) { airlockSync(() => ${READ}, toFailure); }`],
      [
        'casted',
        `export const casted = (file) => airlockSync(() => ${READ} as string, toFailure) as unknown;`,
      ],
      [
        'defaulted',
        lines("import disk from 'node:fs';", wrapper('defaulted', `disk.${READ}`, 'file')),
      ],
      [
        'spaced',
        lines("import * as disk from 'node:fs';", wrapper('spaced', `disk.${READ}`, 'file')),
      ],
    ];

    expect(messagesIn(rule, moduleOf(wrapper('readText', READ)), FIRST)).toStrictEqual([]);
    for (const [name, code] of forms) {
      expect(messagesIn(rule, moduleOf(code), `src/airlocks/${name}.ts`), name).toStrictEqual([
        found(name, READ_KEY),
      ]);
    }
  });

  it('[NRA-03] a different literal argument is a different call', () => {
    expect(pairOf(READ, "readFileSync(file, 'latin1')")).toStrictEqual([]);
  });

  it('[NRA-04] a file outside a border folder is neither reported nor counted', () => {
    const rule = createNoRepeatedAirlockRule();

    expect(messagesIn(rule, moduleOf(wrapper('outer', READ)), OUTSIDE)).toStrictEqual([]);
    expect(messagesIn(rule, moduleOf(wrapper('readText', READ)), FIRST)).toStrictEqual([]);
    expect(messagesIn(rule, moduleOf(wrapper('outer', READ)), OUTSIDE)).toStrictEqual([]);
    expect(messagesIn(rule, moduleOf(wrapper('readAgain', READ)), SECOND)).toStrictEqual([
      found('readAgain', READ_KEY),
    ]);
  });

  it('[NRA-05] a second lint of the first file reports nothing', () => {
    const rule = createNoRepeatedAirlockRule();
    const first = moduleOf(wrapper('readText', READ));

    expect(messagesIn(rule, first, FIRST)).toStrictEqual([]);
    expect(messagesIn(rule, moduleOf(wrapper('readAgain', READ)), SECOND)).toStrictEqual([
      found('readAgain', READ_KEY),
    ]);
    expect(messagesIn(rule, first, FIRST)).toStrictEqual([]);
  });

  it('[NRA-06] a private function, a body with two statements, a call of a local, relative or workspace value and a helper that calls itself are no wrappers', () => {
    const rule = createNoRepeatedAirlockRule();
    const code = lines(
      IMPORTS,
      "import { near } from './near.ts';",
      "import { alias } from '#alias';",
      "import { shared } from '@better-effect/shared';",
      'const local = (file) => file;',
      `function hidden(file) { return airlockSync(() => ${READ}, toFailure); }`,
      `export function twice(file) { const kept = file; return airlockSync(() => ${READ}, toFailure); }`,
      'export function ofLocal(file) { return airlockSync(() => local(file), toFailure); }',
      'export function ofParameter(work) { return airlockSync(() => work(), toFailure); }',
      'export function ofNear(file) { return airlockSync(() => near(file), toFailure); }',
      'export function ofAlias(file) { return airlockSync(() => alias(file), toFailure); }',
      'export function ofShared(file) { return airlockSync(() => shared(file), toFailure); }',
      'function again(work) { return again(work); }',
      `export function looped(file) { return again(() => ${READ}); }`,
    );

    expect(messagesIn(rule, code, FIRST)).toStrictEqual([]);
    expect(messagesIn(rule, code, SECOND)).toStrictEqual([]);
  });

  it('[NRA-07] the options accept both lists and refuse an empty entry and an unknown key', () => {
    const accepts = (options: readonly unknown[]): boolean =>
      acceptsOptions(RULE_NAME, createNoRepeatedAirlockRule(), options);

    expect(accepts([])).toBe(true);
    expect(accepts([{ airlockDirs: ['src/gateways'], airlockModules: ['src/door'] }])).toBe(true);
    expect(accepts([{ airlockDirs: [''] }])).toBe(false);
    expect(accepts([{ airlockModules: [''] }])).toBe(false);
    expect(accepts([{ other: true }])).toBe(false);
  });

  it('[NRA-08] a folder of airlockDirs is a border', () => {
    const rule = createNoRepeatedAirlockRule();
    const options: unknown[] = [{ airlockDirs: ['src/gateways'] }];
    const first = 'src/gateways/first.ts';

    expect(messagesIn(rule, moduleOf(wrapper('readText', READ)), first, options)).toStrictEqual([]);
    expect(
      messagesIn(rule, moduleOf(wrapper('readAgain', READ)), 'src/gateways/second.ts', options),
    ).toStrictEqual([found('readAgain', READ_KEY, first)]);
  });

  it('[NRA-11] the factory reports the same finding under oxlint', () => {
    OxlintRuleTester.describe = (_title, runCases) => {
      runCases();
    };
    OxlintRuleTester.it = (_title, runCase) => {
      runCase();
    };
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
    });
    const folder = join(import.meta.dirname, '../../src/airlocks');

    expect(() => {
      tester.run('no-repeated-airlock factory', createNoRepeatedAirlockRule(), {
        valid: [
          {
            code: moduleOf(wrapper('readText', READ)),
            filename: join(folder, 'repeated-first.ts'),
          },
        ],
        invalid: [
          {
            code: moduleOf(wrapper('readAgain', READ)),
            filename: join(folder, 'repeated-second.ts'),
            output: null,
            errors: [{ messageId: 'repeatedAirlock', line: 5, column: 17 }],
          },
        ],
      });
    }).not.toThrow();
  });

  it('[NRA-12] literal options in another order give one key, and a parameter that shadows an import gives none', () => {
    expect(
      pairOf(
        "readFileSync(file, { encoding: 'utf8', flag: 'r' })",
        "readFileSync(input, { flag: 'r', encoding: 'utf8' })",
      ),
    ).toStrictEqual([found('two', "fs.readFileSync(·, { encoding: 'utf8', flag: 'r' })")]);

    const rule = createNoRepeatedAirlockRule();
    const shadowed = moduleOf(wrapper('shadowed', READ, 'readFileSync, file'));
    expect(messagesIn(rule, shadowed, FIRST)).toStrictEqual([]);
    expect(messagesIn(rule, shadowed, SECOND)).toStrictEqual([]);
    expect(messagesIn(rule, moduleOf(wrapper('readText', READ)), THIRD)).toStrictEqual([]);
  });

  it('[NRA-14] a parse of a file read and a parse of a string are two calls, and two copies of the nested form give one finding', () => {
    const nested = "JSON.parse(readFileSync(input, 'utf8'))";
    const plain = 'JSON.parse(input)';

    expect(pairOf(nested, plain)).toStrictEqual([]);
    expect(pairOf(plain, nested)).toStrictEqual([]);
    expect(pairOf(nested, nested)).toStrictEqual([
      found('two', "JSON.parse(fs.readFileSync(·, 'utf8'))"),
    ]);
  });

  it('[NRA-15] an argument, an array element or an option with a local call, a template that holds a call and a new give no key', () => {
    const calls: readonly string[] = [
      "readFileSync(locate(file), 'utf8')",
      'JSON.parse(locate(file))',
      "execFileSync('git', [locate(file)])",
      "execFileSync('git', [], { cwd: locate(file) })",
      "readFileSync(`${locate(file)}.json`, 'utf8')",
      "readFileSync(new URL('data.json', file), 'utf8')",
    ];

    for (const call of calls) {
      const rule = createNoRepeatedAirlockRule();
      const code = moduleOf('const locate = (file) => file;', wrapper('held', call));
      expect(messagesIn(rule, code, FIRST), call).toStrictEqual([]);
      expect(messagesIn(rule, code, SECOND), call).toStrictEqual([]);
    }
  });

  it('[NRA-20] the literals and spreads inside an array are a part of the key', () => {
    const head = "execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })";
    const status = "execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' })";

    expect(pairOf(head, status)).toStrictEqual([]);
    expect(pairOf(status, head)).toStrictEqual([]);
    expect(pairOf(head, head)).toStrictEqual([found('two', `child_process.${head}`)]);
    expect(
      pairOf("execFileSync('git', [...args])", "execFileSync('git', [...input])"),
    ).toStrictEqual([found('two', "child_process.execFileSync('git', [...·])")]);
    expect(
      pairOf("execFileSync('git', ['status', input])", "execFileSync('git', ['status', file])"),
    ).toStrictEqual([found('two', "child_process.execFileSync('git', ['status', ·])")]);
  });

  it('[NRA-21] an array and an object inside an option are a part of the key', () => {
    const log = (stdio: string, color: string): string =>
      `execFileSync('git', ['log'], { stdio: ['ignore', 'pipe', '${stdio}'], env: { COLOR: '${color}' } })`;

    expect(pairOf(log('inherit', '1'), log('pipe', '1'))).toStrictEqual([]);
    expect(pairOf(log('inherit', '1'), log('inherit', '0'))).toStrictEqual([]);
    expect(pairOf(log('inherit', '1'), log('inherit', '1'))).toStrictEqual([
      found(
        'two',
        "child_process.execFileSync('git', ['log'], { env: { COLOR: '1' }, stdio: ['ignore', 'pipe', 'inherit'] })",
      ),
    ]);
  });

  it('[NRA-22] null, undefined, a negative number, a regular expression and the text of a template are a part of the key, and a template with no expression is the string', () => {
    const different: readonly (readonly [string, string])[] = [
      ['JSON.stringify(input, null, 2)', 'JSON.stringify(input, undefined, 2)'],
      ['parseInt(input, -1)', 'parseInt(input, 1)'],
      ['String(/ab/u)', 'String(/cd/u)'],
      ["readFileSync(`data/${file}.json`, 'utf8')", "readFileSync(`cache/${file}.json`, 'utf8')"],
    ];
    for (const [first, second] of different) {
      expect(pairOf(first, second), `${first} and ${second}`).toStrictEqual([]);
      expect(pairOf(first, first), first).toHaveLength(1);
      expect(pairOf(second, second), second).toHaveLength(1);
    }

    expect(pairOf('readFileSync(`x.json`)', "readFileSync('x.json')")).toStrictEqual([
      found('two', "fs.readFileSync('x.json')"),
    ]);
  });
});

describe('no-repeated-airlock over project folders', () => {
  it('[NRA-09] an unreadable tsconfig.json gives no finding and no throw', () => {
    const projects = makeProjects();
    const code = moduleOf(wrapper('readText', READ));
    const sources = ['first.ts', 'second.ts'].map((file) => ({
      file: projects.at('unreadable', 'src/airlocks', file),
      code,
    }));

    const linted = lintSources(
      createNoRepeatedAirlockRule(),
      projects.root,
      sources,
      [],
      () => undefined,
    );
    removeProjects(projects);

    expect(linted).toStrictEqual([[], []]);
  });

  describe('with two TypeScript programs', () => {
    let root = '';

    beforeEach(() => {
      root = realpathSync(mkdtempSync(join(tmpdir(), 'be-repeated-airlock-')));
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it('[NRA-10] copies in two TypeScript programs are reported', () => {
      const sources = [
        { file: FIRST, code: moduleOf(wrapper('readText', READ)) },
        { file: SECOND, code: moduleOf(wrapper('readAgain', READ)) },
      ].map((source) => writeSource(root, source));

      const linted = lintSources(createNoRepeatedAirlockRule(), root, sources, [], (source) =>
        programOfFiles([source.file]),
      );

      expect(linted.map((messages) => messages.map(({ message }) => message))).toStrictEqual([
        [],
        [found('readAgain', READ_KEY)],
      ]);
    });
  });
});
