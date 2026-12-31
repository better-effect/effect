import { describe, expect, it } from '@rstest/core';
import lint from '@better-effect/lint';
import { diskReader } from '../deviations-audit-disk.ts';
import { audit, formatFinding, plannedRows } from '../deviations-audit.ts';
import type { PlannedRow, RuleRuns } from '../deviations-audit.ts';
import { lintRuleNames, registeredRuleNames } from '../deviations-lint-rules.ts';
import {
  DIRECTORY,
  FILE,
  PART1_HEADER,
  PART2_FILE,
  PART2_HEADER,
  REPO_ROOT,
  deviationRow,
  memoryReader,
  table,
} from './support/deviations.ts';

const REGISTRY = 'packages/lint/src/rules/index.ts';
const moduleOf = (rule: string): string => `packages/lint/src/rules/${rule}.ts`;
const specOf = (rule: string): string => `packages/lint/test/rules/${rule}.spec.ts`;

const BUILT_RULES: readonly string[] = ['no-raw-abort', 'no-signal-swallow'];
const BUILT_ONLY: RuleRuns = (rule) => BUILT_RULES.includes(rule);

type Brief = Pick<PlannedRow, 'file' | 'line' | 'row' | 'rule'>;

const brief = ({ file, line, row, rule }: PlannedRow): Brief => ({ file, line, row, rule });

const part1 = (...cells: readonly string[]): string =>
  table(
    PART1_HEADER,
    cells.map((enforcedBy, index) => deviationRow(`DV-${String(91 + index)}`, { enforcedBy })),
  );

const registryOf = (names: readonly string[]): string =>
  [
    "import { rule } from './rule.ts';",
    "const shadow = { 'not-a-rule': 1 };",
    'export const rules: Readonly<Record<string, YagniRule>> = {',
    ...names.map((name) => `  '${name}': rule,`),
    '};',
  ].join('\n');

const KEEPING_MAP = '.map(([name, value]) => [name, value])';
const DROPPING_FILTER = ".filter(([name]) => name !== 'a-rule')";

const registryThrough = (transform: string): string =>
  [
    "const written = Object.freeze({ 'b-rule': rule, 'a-rule': rule });",
    `export const rules = Object.freeze(Object.fromEntries(Object.entries(written)${transform}));`,
  ].join('\n');

const UNSUPPORTED: readonly (readonly [title: string, transform: string])[] = [
  ['a filter', DROPPING_FILTER],
  ['a filter before a map', `${DROPPING_FILTER}${KEEPING_MAP}`],
  ['a filter after a map', `${KEEPING_MAP}${DROPPING_FILTER}`],
  ['a map that changes the key', '.map(([name, value]) => [`old-${name}`, value])'],
  ['a map that returns another value as the key', '.map(([name, value]) => [value, name])'],
  ['a map with a named callback', '.map(renamed)'],
  ['a map with a block body', '.map(([name, value]) => { return [name, value]; })'],
];

const filesOf = (...paths: readonly string[]): Readonly<Record<string, string>> =>
  Object.fromEntries(paths.map((file) => [file, '']));

const builtFiles = (rule: string): Readonly<Record<string, string>> =>
  filesOf(moduleOf(rule), specOf(rule));

const CELLS: readonly (readonly [title: string, cell: string, names: readonly string[]])[] = [
  ['reads one name', 'Lint `a-rule`', ['a-rule']],
  ['reads a list of names in order', 'Runtime code; lint `a-rule`, `b-rule`', ['a-rule', 'b-rule']],
  [
    'takes a lint inside a code span as text',
    'Types: ``lint `example-rule` syntax``; lint `actual-rule`',
    ['actual-rule'],
  ],
  [
    'skips a nested parenthetical whole and goes on',
    'Lint `a-rule` (when needed (see `old-rule`)), `b-rule`',
    ['a-rule', 'b-rule'],
  ],
  [
    'opens no list at a marker inside a consumed parenthetical',
    'Lint `a-rule` (when needed (see lint `old-rule`)), `b-rule`',
    ['a-rule', 'b-rule'],
  ],
  [
    'consumes a parenthetical that follows a comma',
    'Lint `a-rule`, (when needed (see lint `old-rule`)) `b-rule`',
    ['a-rule', 'b-rule'],
  ],
  [
    'consumes a parenthetical before the first name',
    'Lint (when needed (see lint `old-rule`)) `a-rule`',
    ['a-rule'],
  ],
  [
    'keeps the list open over a parenthetical between two commas',
    'Lint `a-rule`, (note), `b-rule`',
    ['a-rule', 'b-rule'],
  ],
  [
    'drops a parenthetical together with the name inside it',
    'Lint `a-rule` (warning, DL-78; replaces `old-rule`)',
    ['a-rule'],
  ],
  ['ends the list at other text', 'Lint `a-rule` and the `migrate-from-effect` preset', ['a-rule']],
  ['reads two lists in one cell', 'Lint `a-rule`; type test; lint `b-rule`', ['a-rule', 'b-rule']],
  ['returns a repeated name once', 'Lint `a-rule`, `a-rule`; lint `a-rule`', ['a-rule']],
  ['skips a name listed under Types', 'Types: `result-type`; lint `a-rule`', ['a-rule']],
  ['skips a rule without a backticked name', 'Lint rule that rejects the call; runtime code', []],
  ['skips a camel-case name', 'Lint `yieldNow`', []],
  ['returns nothing without the word lint', 'Type test `a-rule`; oxlint `b-rule`', []],
];

const WITHOUT_PLANNED: readonly (readonly [title: string, files: Record<string, string>])[] = [
  ['a malformed row', { [FILE]: part1('Lint `a-rule` | one cell too many') }],
  ['a placeholder cell', { [FILE]: part1('—') }],
  [
    'a table without an "Enforced by" column',
    {
      [FILE]: [
        '| ID | Effect default | better-effect | Kind | Reason | Migration |',
        '|---|---|---|---|---|---|',
        '| DV-90 | Their default | Our default | behaviour | lint `a-rule` | Nothing to do |',
      ].join('\n'),
    },
  ],
  ['no deviations file', {}],
];

describe('deviations-audit enforcement planned', () => {
  it('[DA-13] a row whose lint rules all run has no planned row', () => {
    const text = part1('Lint `no-raw-abort`, `no-signal-swallow`');

    expect(plannedRows(text, FILE, BUILT_ONLY)).toStrictEqual([]);
  });

  it('[DA-14] each rule that does not run is listed with its file, line, row and name', () => {
    const text = part1(
      'Lint `no-raw-abort`, `no-missing-one`, `no-missing-two`',
      'Type test; lint `no-missing-two`',
    );

    const planned = plannedRows(text, FILE, BUILT_ONLY);

    expect(planned.map(brief)).toStrictEqual([
      { file: FILE, line: 3, row: 'DV-91', rule: 'no-missing-one' },
      { file: FILE, line: 3, row: 'DV-91', rule: 'no-missing-two' },
      { file: FILE, line: 4, row: 'DV-92', rule: 'no-missing-two' },
    ]);
    expect(planned.map(formatFinding)[0]).toMatch(
      /^docs\/architecture\/arc42\/effect-deviations\.md:3: DV-91 enforcement planned: lint rule `no-missing-one`/u,
    );
  });

  for (const [title, cell, names] of CELLS) {
    it(`[DA-15] ${title}`, () => {
      expect(lintRuleNames(cell)).toStrictEqual(names);
    });
  }

  it('[DA-16] a rule runs only with a registry key, a module and a spec', () => {
    const reader = memoryReader({
      [FILE]: part1('Lint `only-module`, `only-spec`, `unregistered`, `both`'),
      [REGISTRY]: registryOf(['only-module', 'only-spec', 'both']),
      ...filesOf(moduleOf('only-module'), specOf('only-spec')),
      ...builtFiles('unregistered'),
      ...builtFiles('both'),
    });

    expect(audit(reader).planned.map((item) => item.rule)).toStrictEqual([
      'only-module',
      'only-spec',
      'unregistered',
    ]);
  });

  it('[DA-16] without a registry file a rule with a module and a spec stays planned', () => {
    const reader = memoryReader({ [FILE]: part1('Lint `both`'), ...builtFiles('both') });

    expect(audit(reader).planned.map((item) => item.rule)).toStrictEqual(['both']);
  });

  it('[DA-17] planned rows are no findings and come in file order, then row order', () => {
    const reader = memoryReader({
      [FILE]: part1('Lint `b-rule`', 'Lint `a-rule`'),
      [PART2_FILE]: table(PART2_HEADER, [deviationRow('DV-93', { enforcedBy: 'Lint `c-rule`' })]),
    });

    const report = audit(reader);

    expect(report.findings).toStrictEqual([]);
    expect(report.planned.map(brief)).toStrictEqual([
      { file: PART2_FILE, line: 3, row: 'DV-93', rule: 'c-rule' },
      { file: FILE, line: 3, row: 'DV-91', rule: 'b-rule' },
      { file: FILE, line: 4, row: 'DV-92', rule: 'a-rule' },
    ]);
  });

  for (const [title, files] of WITHOUT_PLANNED) {
    it(`[DA-18] there is no planned row for ${title}`, () => {
      expect(audit(memoryReader(files)).planned).toStrictEqual([]);
      expect(plannedRows(files[FILE] ?? '', FILE, () => false)).toStrictEqual([]);
    });
  }

  it('[DA-19] the synced tables have no findings and every planned rule really does not run', () => {
    const reader = diskReader(REPO_ROOT);
    const registered = registeredRuleNames(reader.readFile(REGISTRY));

    const report = audit(reader);

    expect(report.findings.map(formatFinding)).toStrictEqual([]);
    for (const item of report.planned) {
      expect(item.row).toMatch(/^DV-\d+$/u);
      expect(
        registered.includes(item.rule) &&
          reader.exists(moduleOf(item.rule)) &&
          reader.exists(specOf(item.rule)),
        item.rule,
      ).toBe(false);
    }
  });

  it('[DA-20] the disk reader tells a file that exists from one that does not', () => {
    const reader = diskReader(REPO_ROOT);

    expect(reader.exists(REGISTRY)).toBe(true);
    expect(reader.exists(`${DIRECTORY}/no-such-file.md`)).toBe(false);
  });

  it('[DA-21] the registry keys are read in order and quoted keys outside it are ignored', () => {
    expect(registeredRuleNames(registryOf(['b-rule', 'a-rule']))).toStrictEqual([
      'b-rule',
      'a-rule',
    ]);
  });

  it('[DA-21] an empty registry and a text without one give no name', () => {
    expect(registeredRuleNames(registryOf([]))).toStrictEqual([]);
    expect(registeredRuleNames("const shadow = { 'not-a-rule': 1 };")).toStrictEqual([]);
  });

  it('[DA-22] every rule of the real registry has a module and a spec', () => {
    const reader = diskReader(REPO_ROOT);

    const names = registeredRuleNames(reader.readFile(REGISTRY));

    expect(names.length).toBeGreaterThan(0);
    expect(
      names.filter((name) => !reader.exists(moduleOf(name)) || !reader.exists(specOf(name))),
    ).toStrictEqual([]);
  });

  for (const [title, transform] of UNSUPPORTED) {
    it(`[DA-23] a registry through ${title} gives no name`, () => {
      expect(registeredRuleNames(registryThrough(transform))).toStrictEqual([]);
    });
  }

  it('[DA-24] a filtered-out rule with a module and a spec stays planned', () => {
    const reader = memoryReader({
      [FILE]: part1('Lint `a-rule`'),
      [REGISTRY]: registryThrough(DROPPING_FILTER),
      ...builtFiles('a-rule'),
    });

    expect(audit(reader).planned.map((item) => item.rule)).toStrictEqual(['a-rule']);
  });

  it('[DA-25] [regression] a map that returns the bound key keeps every key in source order', () => {
    expect(registeredRuleNames(registryThrough(KEEPING_MAP))).toStrictEqual(['b-rule', 'a-rule']);
  });

  it('[DA-26] [regression] the real registry gives its run-time keys in source order', () => {
    const names = registeredRuleNames(diskReader(REPO_ROOT).readFile(REGISTRY));

    expect(names).toStrictEqual(Object.keys(lint.rules));
  });
});
