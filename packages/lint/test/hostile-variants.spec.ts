import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { rules } from '../src/rules/index.ts';
import { checked } from './support/hostile-lint.ts';
import {
  afterOpenLine,
  followedByOpenLines,
  hiddenByParameters,
  insideClassField,
  insideDecoratedMethod,
  parenthesizedModules,
  splitSample,
  withByteOrderMark,
  withCommentInGaps,
  withWindowsLines,
} from './support/hostile-variants.ts';
import { keyOf } from './support/site-case.ts';
import type { SiteCase } from './support/site-case.ts';
import { OP_RULE_CASES } from './support/site-cases-op-rules.ts';
import { FIX_CASES } from './support/site-cases.ts';

const BYTE_ORDER_MARK = '\uFEFF';
const LONE_LINE_FEED = /(?<!\r)\n/u;

const REPORTED_ON_THE_IMPORT_LINE: Readonly<Record<string, readonly string[]>> = {
  'migrate-imports/autoRemoveSpecifier': ['autoRemoveSpecifier', 'autoAddImport'],
  'migrate-imports/fallbackImportShape': ['fallbackImportShape'],
  'migrate-imports/fallbackModule': ['fallbackModule'],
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

const REPORTED_WITH_ANY_NAME: Readonly<Record<string, readonly string[]>> = {
  'no-comments/comment': ['comment'],
  'no-renamed-api/renamedApi': ['renamedApi'],
  'no-underscore-tag/underscoreTag': ['underscoreTag'],
};

const REPORTED_BEHIND_A_PARAMETER: Readonly<Record<string, readonly string[]>> = {
  ...REPORTED_ON_THE_IMPORT_LINE,
  ...REPORTED_IN_A_TYPE,
  ...REPORTED_WITHOUT_THE_IMPORT,
  ...REPORTED_WITH_ANY_NAME,
};

const SCHEMA_FORMATTER_IN_A_CLASS: readonly string[] = ['autoSchemaError', 'autoErrorIssues'];

const REPORTED_IN_A_CLASS: Readonly<Record<string, readonly string[]>> = {
  'explicit-return-type/missingReturnType': [],
  'migrate-schema/autoIssueFormat': SCHEMA_FORMATTER_IN_A_CLASS,
  'migrate-schema/autoIssueFormatter': SCHEMA_FORMATTER_IN_A_CLASS,
  'migrate-schema/autoIssueRead': SCHEMA_FORMATTER_IN_A_CLASS,
  'migrate-tagged-error/autoErrorTagRead': [],
  'migrate-tagged-error/noteErrorWire': [],
};

const CLASS_PLACES = [
  { place: 'a decorated method', wrap: insideDecoratedMethod },
  { place: 'a class field', wrap: insideClassField },
] as const;

const COMMENTS: readonly string[] = ['/* kept */', '// kept\n'];
const KEPT = 'kept';
const RE_EXPORT = 'migrate-imports/fallbackReExport';
const COMMENT_REMOVER = 'no-comments';

const withoutLineNames = (output: string): string => output.replaceAll(/_L\d+/gu, '_L');

const sampleOf = (rule: string): SiteCase => {
  const found = OP_RULE_CASES.find((sample) => sample.rule === rule);
  assert(found !== undefined);
  return found;
};

describe('fixing rules on hostile sources', () => {
  it('[HOS-01] [regression] every rule that writes a fix has a sample', () => {
    const fixing = Object.entries(rules)
      .filter(([, rule]) => rule.meta?.fixable !== undefined)
      .map(([name]) => name);
    const sampled = new Set(FIX_CASES.map(({ rule }) => rule));

    expect(fixing.length).toBeGreaterThan(0);
    expect(fixing.filter((name) => !sampled.has(name))).toStrictEqual([]);
  });

  for (const sample of FIX_CASES) {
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

  for (const sample of FIX_CASES.filter(({ code }) => code.includes('\n'))) {
    const { code } = sample;

    it(`[HOS-04] ${keyOf(sample)}: a file with Windows line ends keeps them on every line`, () => {
      const { output } = checked(sample, withWindowsLines(code));

      expect(output).not.toMatch(LONE_LINE_FEED);
      expect(output.replaceAll('\r\n', '\n')).toBe(checked(sample, code).output);
    });
  }

  it('[HOS-07] a file that mixes line ends gets the text of the fix as the rule wrote it (exceptional)', () => {
    const [first] = FIX_CASES.filter(({ messageId }) => messageId === 'autoFlip');
    assert(first !== undefined);
    const plain = checked(first, first.code).output;
    const mixed = checked(first, `${first.code}\nconst a = 1;\r\n`).output;

    expect(mixed).toBe(`${plain}\nconst a = 1;\r\n`);
  });

  for (const sample of FIX_CASES.filter(({ code }) => splitSample(code).locals.length > 0)) {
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

  for (const { place, wrap } of CLASS_PLACES) {
    for (const sample of FIX_CASES.filter((found) => keyOf(found) !== RE_EXPORT)) {
      const key = keyOf(sample);

      it(`[HOS-08] ${key}: inside ${place} the fix parses, is stable and reports the same`, () => {
        const { reports, output, fatal } = checked(sample, wrap(sample.code));

        expect(reports).toStrictEqual(
          REPORTED_IN_A_CLASS[key] ?? checked(sample, sample.code).reports,
        );
        expect(fatal).toStrictEqual([]);
        expect(checked(sample, output).output).toBe(output);
      });
    }
  }

  for (const sample of FIX_CASES) {
    const { code } = sample;

    it(`[HOS-09] ${keyOf(sample)}: a next line that starts with a bracket stays a statement of its own`, () => {
      const plain = checked(sample, code).output;

      expect(followedByOpenLines.map((wrap) => checked(sample, wrap(code)).output)).toStrictEqual(
        followedByOpenLines.map((wrap) => wrap(plain)),
      );
    });
  }

  for (const sample of FIX_CASES.filter(({ code }) => splitSample(code).imports !== '')) {
    it(`[HOS-10] ${keyOf(sample)}: a line before the code that ends with no semicolon stays a statement of its own`, () => {
      const { output, fatal } = checked(sample, afterOpenLine(sample.code));

      expect(fatal).toStrictEqual([]);
      expect(withoutLineNames(output)).toBe(
        withoutLineNames(afterOpenLine(checked(sample, sample.code).output)),
      );
    });
  }

  for (const sample of OP_RULE_CASES.filter(({ rule }) => rule !== COMMENT_REMOVER)) {
    it(`[HOS-11] [regression] ${keyOf(sample)}: a comment at any place of the code is written once`, () => {
      const outputs = COMMENTS.flatMap((comment) => withCommentInGaps(sample.code, comment))
        .map((code) => checked(sample, code))
        .filter(({ fatal }) => fatal.length === 0)
        .map(({ output }) => output);

      expect(outputs.length).toBeGreaterThan(0);
      expect(outputs.filter((output) => output.split(KEPT).length !== 2)).toStrictEqual([]);
    });
  }

  it('[HOS-12] a comment next to the replaced code moves in front of the statement', () => {
    const sample = sampleOf('no-traced-single-op');
    const code = sample.code.replace("op('charge')", "/* kept */ op('charge')");

    expect(checked(sample, code).output).toContain(
      "/* kept */ export const work = op('charge')(async () => 1);",
    );
  });

  it('[HOS-13] a directive inside the replaced code withholds the fix (exceptional)', () => {
    const sample = sampleOf('no-traced-single-op');
    const code = sample.code.replace("op('charge')", "\n// @ts-expect-error\nop('charge')");

    expect(checked(sample, code).output).toBe(code);
  });
});
