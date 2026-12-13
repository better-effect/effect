// `@better-effect/disable-needs-reason` in the presets, run by the real ESLint Linter.
//
// This BDD description is the source the unit tests are written from. Each case is one
// criterion of issue #337 (DR-20 to DR-25). The rule is an error in `recommended`, `strict` and
// `migrate-from-effect`, and in this repository's oxlint config. A bare disable is reported on
// its own line; a disable with a rule and a reason is not reported; the rule cannot be silenced
// on a line by a disable that has no reason.

import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { PLUGIN_PREFIX, plugin, presets } from '../src/presets.ts';
import type { RuleLevel } from '../src/presets.ts';
import type { PresetName } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { renderOxlintrc } from '../src/repo/oxlint-config.ts';
import { repoConfigs } from '../src/repo/repo-configs.ts';
import { eslintPluginOf } from './harness.ts';

const RULE = 'disable-needs-reason';
const RULE_ID = `${PLUGIN_PREFIX}/${RULE}`;
const PRESET_NAMES: readonly PresetName[] = ['recommended', 'strict', 'migrate-from-effect'];

function levelOf(name: PresetName): RuleLevel {
  return presets[name][RULE_ID] ?? 'off';
}

function lintWith(name: PresetName, code: string): Linter.LintMessage[] {
  expect(levelOf(name)).toBe('error');
  const linter = new Linter({ configType: 'flat' });
  return linter.verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { [PLUGIN_PREFIX]: eslintPluginOf(plugin) },
        rules: { [RULE_ID]: levelOf(name) },
      },
    ],
    { filename: 'src/sample.ts' },
  );
}

function ruleFindings(messages: readonly Linter.LintMessage[]): Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === RULE_ID);
}

describe('disable-needs-reason in the presets', () => {
  for (const name of PRESET_NAMES) {
    describe(`preset ${name}`, () => {
      it(`[DR-20 ${name}] a bare file disable is an error on its own line, twice`, () => {
        const findings = ruleFindings(lintWith(name, '/* eslint-disable */'));
        expect(findings.map((finding) => finding.severity)).toStrictEqual([2, 2]);
        expect(findings.map((finding) => finding.line)).toStrictEqual([1, 1]);
        expect(findings[0]?.message).toContain('names no rule');
        expect(findings[1]?.message).toContain('no reason after `--`');
      });

      it(`[DR-21 ${name}] a bare same-line disable is an error twice`, () => {
        const findings = ruleFindings(lintWith(name, 'export const a = 1; // eslint-disable-line'));
        expect(findings.map((finding) => finding.severity)).toStrictEqual([2, 2]);
        expect(findings.map((finding) => finding.line)).toStrictEqual([1, 1]);
      });

      it(`[DR-22 ${name}] a rule without a reason is one error`, () => {
        const findings = ruleFindings(
          lintWith(name, '// eslint-disable-next-line no-console\nconsole.log(1);'),
        );
        expect(findings.map((finding) => finding.severity)).toStrictEqual([2]);
        expect(findings.map((finding) => finding.line)).toStrictEqual([1]);
      });

      it(`[DR-23 ${name}] a rule with a reason is not reported`, () => {
        const findings = ruleFindings(
          lintWith(
            name,
            '// eslint-disable-next-line no-console -- the CLI prints to stdout\nconsole.log(1);',
          ),
        );
        expect(findings).toStrictEqual([]);
      });

      it(`[DR-24 ${name}] the rule cannot be silenced on a line without a reason`, () => {
        const findings = ruleFindings(
          lintWith(name, `export const a = 1; // eslint-disable-line ${RULE_ID}`),
        );
        expect(findings.map((finding) => finding.severity)).toStrictEqual([2]);
        expect(findings.map((finding) => finding.line)).toStrictEqual([1]);
      });
    });
  }

  it('[DR-25] the repository oxlint config and the eslint config hold the rule once, in oxlint only', () => {
    const parsed: unknown = JSON.parse(renderOxlintrc());
    const rules = isRecord(parsed) ? parsed['rules'] : undefined;
    expect(isRecord(rules) ? rules[RULE_ID] : undefined).toBe('error');
    const eslintText = JSON.stringify(repoConfigs.eslint);
    expect(eslintText.includes(RULE)).toBe(false);
  });
});
