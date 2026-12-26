import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../../src/catalogue.ts';
import { compatRule } from '../../src/compat/rule.ts';
import { compatMarker, compatTable } from '../../src/compat/table.ts';
import { OXLINT_PRESET_FILES, buildPresets, configs, plugin, presets } from '../../src/presets.ts';
import type { FlatConfigEntry } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';
import { eslintMessages } from '../support/options.ts';
import { COMPAT_IDS, COMPAT_TEXTS } from '../support/preset-members.ts';
import { fullId, oxlintJSON } from '../support/preset-rows.ts';

const FIRST = 'sequential-concurrency';
const MESSAGE =
  "`concurrency: 1` keeps Effect's one-at-a-time default here. Fix: remove `concurrency: 1` when these calls may run in parallel";
const OTHER_PRESETS = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'adopt',
] as const;

const markerOf = (piece: string): string => compatMarker(piece) ?? '';

const docComment = (text: string): string => `/** ${text} */`;

function reportsWith(ruleId: string, marker: string, code: string) {
  const rule = compatRule(ruleId, marker);
  return eslintMessages({ [ruleId]: rule }, code, 'a.ts').map((found) => ({
    message: found.message,
    line: found.line,
    column: found.column,
    endColumn: found.endColumn,
  }));
}

const reportsOf = (piece: string, code: string) =>
  reportsWith(`no-legacy-${piece}`, markerOf(piece), code);

const flatRules = (entries: readonly FlatConfigEntry[]): Readonly<Record<string, unknown>> =>
  Object.fromEntries(entries.flatMap((entry) => Object.entries(entry.rules)));

describe('[no-legacy-sequential-concurrency][no-legacy-airlock-no-retry][no-legacy-build-not-retried][no-legacy-fixed-window][no-legacy-wire-tag][no-legacy-tag-kind-codec][no-legacy-unbounded-capacity][no-legacy-unbounded-retry][DL-236] one migrate rule per compat piece', () => {
  it('[NLR-01] the rule of a piece reports a doc comment that holds its marker, at the marker', () => {
    const marker = markerOf(FIRST);
    const column = '/** '.length + 1;
    expect(reportsOf(FIRST, `${docComment(marker)}\nexport const limit = 1;\n`)).toStrictEqual([
      { message: MESSAGE, line: 1, column, endColumn: column + marker.length },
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

  it('[NLR-05] each generated rule is registered under its rule id and reports the marker of its own piece with its own message', () => {
    expect(COMPAT_IDS.filter((id) => rules[id] === undefined)).toStrictEqual([]);
    expect(COMPAT_IDS.filter((id) => plugin.rules[id] === undefined)).toStrictEqual([]);
    const registered = Object.fromEntries(
      Object.entries(plugin.rules).filter(([id]) => COMPAT_IDS.includes(id)),
    );
    const code = compatTable()
      .map((entry) => `${docComment(markerOf(entry.id))}\n`)
      .join('');
    expect(
      eslintMessages(registered, code, 'a.ts').map(({ ruleId, message, line }) => ({
        ruleId,
        message,
        line,
      })),
    ).toStrictEqual(
      COMPAT_IDS.map((id, index) => {
        const [what, fix] = COMPAT_TEXTS[index] ?? ['', ''];
        return { ruleId: `h/${id}`, message: `${what}. Fix: ${fix}`, line: index + 1 };
      }),
    );
  });

  it('[NLR-06] migrate-from-effect holds each generated rule at warn, in the flat config and the oxlint preset', () => {
    const flat = flatRules(configs['migrate-from-effect']);
    const oxlint = oxlintJSON('migrate-from-effect').rules;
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
    for (const name of OXLINT_PRESET_FILES.filter((file) => file !== 'migrate-from-effect')) {
      const shipped = Object.keys(oxlintJSON(name).rules);
      expect(
        ids.filter((id) => shipped.includes(id)),
        name,
      ).toStrictEqual([]);
    }
  });

  it('[NLR-08] [regression] the hand-written rows keep their level in migrate-from-effect', () => {
    for (const id of ['race-semantics', 'no-effect-import', 'migrate-imports']) {
      expect(presets['migrate-from-effect'][fullId(id)], id).toBe('error');
    }
  });

  it('[NLR-09] two markers of the piece in one comment are reported each on its own line', () => {
    const code = [
      '/**',
      ` * ${markerOf(FIRST)}`,
      ` * ${markerOf('wire-tag')}`,
      ` * ${markerOf(FIRST)}`,
      ' */',
      'export const limit = 1;',
      '',
    ].join('\n');
    expect(reportsOf(FIRST, code).map((found) => found.line)).toStrictEqual([2, 4]);
  });

  it('[NLR-10] a compat row and a copy of it stay at warn, and a hand-written row is raised to error', () => {
    const compatRows = CATALOGUE.filter((entry) => COMPAT_IDS.includes(entry.id));
    expect(compatRows.map((entry) => entry.id)).toStrictEqual(COMPAT_IDS);
    for (const entry of compatRows) {
      for (const given of [entry, { ...entry }]) {
        expect(buildPresets([given])['migrate-from-effect'][fullId(entry.id)], entry.id).toBe(
          'warn',
        );
      }
    }
    const race = CATALOGUE.filter((entry) => entry.id === 'race-semantics');
    for (const given of [race, race.map((entry) => ({ ...entry }))]) {
      expect(buildPresets(given)['migrate-from-effect'][fullId('race-semantics')]).toBe('error');
    }
  });

  it('[NLR-11] a rule with an empty marker ends and reports nothing', () => {
    const code = '// an ordinary comment\nexport const limit = 1;\n';
    expect(reportsWith('no-legacy-wire-tag', '', code)).toStrictEqual([]);
  });
});
