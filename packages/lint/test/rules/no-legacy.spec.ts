import { describe, expect, it } from '@rstest/core';
import { compatRule } from '../../src/compat/rule.ts';
import { compatMarker, compatTable } from '../../src/compat/table.ts';
import { configs, plugin, presets } from '../../src/presets.ts';
import type { FlatConfigEntry } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';
import { eslintMessages } from '../support/options.ts';
import { fullId, oxlintJson } from '../support/preset-rows.ts';

const FIRST = 'sequential-concurrency';
const MESSAGE =
  "`concurrency: 1` keeps Effect's one-at-a-time default here. Fix: remove `concurrency: 1` when these calls may run in parallel";
const COMPAT_IDS: readonly string[] = compatTable().map((entry) => entry.ruleId);
const OTHER_PRESETS = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'adopt',
] as const;

const markerOf = (piece: string): string => compatMarker(piece) ?? '';

const docComment = (text: string): string => `/** ${text} */`;

function reportsOf(piece: string, code: string) {
  const ruleId = `no-legacy-${piece}`;
  const rule = compatRule(ruleId, markerOf(piece));
  return eslintMessages({ [ruleId]: rule }, code, 'a.ts').map((found) => ({
    message: found.message,
    line: found.line,
    column: found.column,
    endColumn: found.endColumn,
  }));
}

const flatRules = (entries: readonly FlatConfigEntry[]): Readonly<Record<string, unknown>> =>
  Object.fromEntries(entries.flatMap((entry) => Object.entries(entry.rules)));

describe('[no-legacy][DL-236] one migrate rule per compat piece', () => {
  it('[NLR-01] the rule of a piece reports a doc comment that holds its marker, at the comment', () => {
    const comment = docComment(markerOf(FIRST));
    expect(reportsOf(FIRST, `${comment}\nexport const limit = 1;\n`)).toStrictEqual([
      { message: MESSAGE, line: 1, column: 1, endColumn: comment.length + 1 },
    ]);
  });

  it('[NLR-02] two markers of the piece in one file give two reports in source order', () => {
    const comment = docComment(markerOf(FIRST));
    const code = `${comment}\nexport const a = 1;\n${comment}\nexport const b = 1;\n`;
    expect(reportsOf(FIRST, code).map((found) => found.line)).toStrictEqual([1, 3]);
  });

  it('[NLR-03] the marker of another piece is reported by the rule of that piece only', () => {
    const code = `${docComment(markerOf('unbounded-retry'))}\nexport const times = 1;\n`;
    expect(reportsOf('unbounded-capacity', code)).toStrictEqual([]);
    expect(reportsOf('unbounded-retry', code)).toHaveLength(1);
  });

  it('[NLR-04] a plain @deprecated, other deprecated text and a marker in a string are not reported', () => {
    const code = [
      '/** @deprecated */',
      'export const a = 1;',
      `/** @deprecated use b instead (compat: ${FIRST}) */`,
      'export const b = 1;',
      `export const text = '${markerOf(FIRST).replaceAll("'", "\\'")}';`,
      '',
    ].join('\n');
    expect(reportsOf(FIRST, code)).toStrictEqual([]);
  });

  it('[NLR-05] each generated rule is registered under its rule id', () => {
    expect(COMPAT_IDS.filter((id) => rules[id] === undefined)).toStrictEqual([]);
    expect(COMPAT_IDS.filter((id) => plugin.rules[id] === undefined)).toStrictEqual([]);
  });

  it('[NLR-06] migrate-from-effect holds each generated rule at warn, in the flat config and the oxlint preset', () => {
    const flat = flatRules(configs['migrate-from-effect']);
    const oxlint = oxlintJson('migrate-from-effect').rules;
    for (const id of COMPAT_IDS) {
      expect(presets['migrate-from-effect'][fullId(id)], id).toBe('warn');
      expect(flat[fullId(id)], id).toBe('warn');
      expect(oxlint[fullId(id)], id).toBe('warn');
    }
  });

  it('[NLR-07] of all presets only migrate-from-effect holds the generated rules', () => {
    const ids = COMPAT_IDS.map(fullId);
    const migrate = Object.keys(presets['migrate-from-effect']);
    expect(ids.filter((id) => !migrate.includes(id))).toStrictEqual([]);
    for (const name of OTHER_PRESETS) {
      const held = [...Object.keys(presets[name]), ...Object.keys(flatRules(configs[name]))];
      expect(
        ids.filter((id) => held.includes(id)),
        name,
      ).toStrictEqual([]);
    }
    const shipped = Object.keys(oxlintJson('recommended').rules);
    expect(ids.filter((id) => shipped.includes(id))).toStrictEqual([]);
  });

  it('[NLR-08] [regression] the hand-written rows keep their level in migrate-from-effect', () => {
    for (const id of ['race-semantics', 'no-effect-import', 'migrate-imports']) {
      expect(presets['migrate-from-effect'][fullId(id)], id).toBe('error');
    }
  });
});
