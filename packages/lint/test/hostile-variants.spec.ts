import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rules } from '../src/rules/index.ts';
import { rulesOf } from './harness.ts';
import {
  hiddenByParameters,
  parenthesizedModules,
  splitSample,
  withByteOrderMark,
  withWindowsLines,
} from './support/hostile-variants.ts';
import { SITE_CASES } from './support/site-cases.ts';
import type { SiteCase } from './support/site-cases.ts';

interface Checked {
  readonly reports: readonly string[];
  readonly output: string;
  readonly fatal: readonly string[];
}

const FILENAME = 'src/sample.ts';
const BYTE_ORDER_MARK = '\uFEFF';
const LONE_LINE_FEED = /(?<!\r)\n/u;

const REPORTED_ON_THE_IMPORT_LINE: Readonly<Record<string, readonly string[]>> = {
  'migrate-imports/autoRemoveSpecifier': ['autoRemoveSpecifier', 'autoAddImport'],
  'migrate-imports/fallbackImportShape': ['fallbackImportShape'],
  'migrate-imports/fallbackModule': ['fallbackModule'],
  'migrate-run/autoPluginImport': ['autoPluginImport'],
  'migrate-run/autoPluginTest': ['autoPluginImport'],
};

const REPORTED_IN_A_TYPE: Readonly<Record<string, readonly string[]>> = {
  'migrate-gen/autoEffectType': ['autoEffectType'],
  'migrate-option/autoConstruct': ['autoType'],
  'migrate-option/autoType': ['autoType'],
  'migrate-schema/autoErrorIssues': ['autoSchemaError', 'autoErrorIssues'],
  'migrate-schema/autoIssueFormat': ['autoSchemaError', 'autoErrorIssues'],
  'migrate-schema/autoIssueFormatter': ['autoSchemaError', 'autoErrorIssues'],
  'migrate-schema/autoIssueRead': ['autoSchemaError', 'autoErrorIssues'],
  'migrate-schema/autoSchemaError': ['autoSchemaError'],
  'migrate-services/autoLayerParamType': ['autoLayerParamType'],
  'migrate-services/autoLayerReturnType': ['fallbackLayer'],
  'migrate-services/autoLayerType': ['autoLayerType'],
  'migrate-services/autoServiceDeps': ['autoServiceDeps'],
  'migrate-services/fallbackLayer': ['fallbackLayer'],
};

const REPORTED_WITHOUT_THE_IMPORT: Readonly<Record<string, readonly string[]>> = {
  'migrate-run/autoRunFactoryDeps': ['autoRunFactoryDeps'],
  'migrate-schedule/suggestRetryOnValue': ['suggestRetryOnValue'],
};

const REPORTED_BEHIND_A_PARAMETER: Readonly<Record<string, readonly string[]>> = {
  ...REPORTED_ON_THE_IMPORT_LINE,
  ...REPORTED_IN_A_TYPE,
  ...REPORTED_WITHOUT_THE_IMPORT,
};

const keyOf = ({ rule, messageId }: SiteCase): string => `${rule}/${messageId}`;

function checked({ rule, options = [], filename = FILENAME }: SiteCase, code: string): Checked {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: ['error', ...options] },
    },
  ];
  const linter = new Linter();
  const reports = linter.verify(code, config, { filename });
  const { output, messages } = linter.verifyAndFix(code, config, filename);
  return {
    reports: reports.map((message) => message.messageId ?? message.message),
    output,
    fatal: messages.filter((message) => message.fatal === true).map(({ message }) => message),
  };
}

describe('migrate rules on hostile sources', () => {
  it('[HOS-01] [regression] every migrate rule that writes a fix has a sample', () => {
    const fixing = Object.entries(rules)
      .filter(([name, rule]) => name.startsWith('migrate-') && rule.meta?.fixable !== undefined)
      .map(([name]) => name);
    const sampled = new Set(SITE_CASES.map(({ rule }) => rule));

    expect(fixing.length).toBeGreaterThan(0);
    expect(fixing.filter((name) => !sampled.has(name))).toStrictEqual([]);
  });

  for (const sample of SITE_CASES) {
    const key = keyOf(sample);
    const { code } = sample;

    it(`[HOS-02] ${key}: the output of the fix parses and a second run leaves it unchanged`, () => {
      const { output, fatal } = checked(sample, code);

      expect(fatal).toStrictEqual([]);
      expect(checked(sample, output).output).toBe(output);
    });

    it(`[HOS-03] ${key}: a byte order mark stays first and changes nothing else`, () => {
      const plain = checked(sample, code);

      expect(checked(sample, withByteOrderMark(code))).toStrictEqual({
        ...plain,
        output: `${BYTE_ORDER_MARK}${plain.output}`,
      });
    });
  }

  for (const sample of SITE_CASES.filter(({ code }) => code.includes('\n'))) {
    const { code } = sample;

    it(`[HOS-04] ${keyOf(sample)}: a file with Windows line ends keeps them on every line`, () => {
      const { output } = checked(sample, withWindowsLines(code));

      expect(output).not.toMatch(LONE_LINE_FEED);
      expect(output.replaceAll('\r\n', '\n')).toBe(checked(sample, code).output);
    });
  }

  it('[HOS-07] a file that mixes line ends gets the text of the fix as the rule wrote it (exceptional)', () => {
    const [first] = SITE_CASES.filter(({ messageId }) => messageId === 'autoFlip');
    assert(first !== undefined);
    const plain = checked(first, first.code).output;
    const mixed = checked(first, `${first.code}\nconst a = 1;\r\n`).output;

    expect(mixed).toBe(`${plain}\nconst a = 1;\r\n`);
  });

  for (const sample of SITE_CASES.filter(({ code }) => splitSample(code).locals.length > 0)) {
    const key = keyOf(sample);
    const { code } = sample;

    it(`[HOS-05] ${key}: a name that a parameter hides is not read as the import`, () => {
      expect(checked(sample, hiddenByParameters(code)).reports).toStrictEqual(
        REPORTED_BEHIND_A_PARAMETER[key] ?? [],
      );
    });

    it(`[HOS-06] ${key}: parentheses around the module name change no report`, () => {
      expect(checked(sample, parenthesizedModules(code)).reports).toStrictEqual(
        checked(sample, code).reports,
      );
    });
  }
});
