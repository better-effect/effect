import { describe, expect, it } from '@rstest/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { presets, renderOxlintPreset } from '../../src/presets.ts';
import type { PresetRules } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import { rules } from '../../src/rules/index.ts';
import { PLATFORM_ERROR_CLASSES, noGenericErrorRule } from '../../src/rules/no-generic-error.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { acceptsOptions, eslintMessages, optionsError } from '../support/options.ts';
import {
  lines,
  SAMPLE_FILE,
  OP_BODY_THROW,
  FAILED_CLASS,
  KERNEL_OPTIONS,
} from '../support/generic-error-sources.ts';

const PRESET_DIR = path.resolve(import.meta.dirname, '../../presets/oxlint');

const schemaProbe: YagniRule = { ...noGenericErrorRule, createOnce: () => ({}) };

const SCRIPT: Linter.LanguageOptions = { parser: tseslint.parser, sourceType: 'script' };

function scriptMessages(code: string): readonly Partial<Linter.LintMessage>[] {
  return eslintMessages({ 'no-generic-error': noGenericErrorRule }, code, SAMPLE_FILE, SCRIPT).map(
    ({ messageId, line, column, fatal }) => ({ messageId, line, column, fatal }),
  );
}

describe('no-generic-error beyond the case table', () => {
  it('[no-generic-error] the message for a reported class carries the class name and the base', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule },
      FAILED_CLASS('TypeError'),
      SAMPLE_FILE,
    );
    expect(messages.map((message) => message.message)).toStrictEqual([
      "`class Failed extends TypeError` has no literal `name` and no typed fields, so callers cannot match it exhaustively. Fix: Replace `extends TypeError` with `extends NamedError('Failed')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`",
    ]);
  });

  it('[no-generic-error] the rule has the ids genericError and platformErrorSubclass and no others', () => {
    expect(Object.keys(noGenericErrorRule.meta?.messages ?? {}).toSorted()).toStrictEqual([
      'genericError',
      'platformErrorSubclass',
    ]);
  });

  it('[no-generic-error] the class report has no autofix and no suggestion', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule },
      FAILED_CLASS('Error'),
      SAMPLE_FILE,
    );
    expect(messages).toHaveLength(1);
    expect(messages.map((message) => message.fix)).toStrictEqual([undefined]);
    expect(messages.map((message) => message.suggestions)).toStrictEqual([undefined]);
    expect(noGenericErrorRule.meta?.fixable).toBeUndefined();
    expect(noGenericErrorRule.meta?.hasSuggestions).toBeUndefined();
  });

  it('[no-generic-error] PLATFORM_ERROR_CLASSES holds exactly the ten platform error names', () => {
    expect([...PLATFORM_ERROR_CLASSES].toSorted()).toStrictEqual([
      'AggregateError',
      'DOMException',
      'Error',
      'EvalError',
      'RangeError',
      'ReferenceError',
      'SuppressedError',
      'SyntaxError',
      'TypeError',
      'URIError',
    ]);
  });

  it('[no-generic-error] [regression] `new` of a platform error class other than Error stays allowed', () => {
    expect(
      eslintMessages(
        { 'no-generic-error': noGenericErrorRule },
        lines(
          "export const kinds = [new TypeError('x'), new AggregateError([], 'x'), new DOMException('x')];",
        ),
        SAMPLE_FILE,
      ),
    ).toStrictEqual([]);
  });

  it('[no-generic-error] with `no-throw-in-op` on, the same throw gets one report from each rule', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule, 'no-throw-in-op': noThrowInOpRule },
      OP_BODY_THROW,
      'src/check.ts',
    );
    expect(messages.filter((message) => message.fatal === true)).toStrictEqual([]);
    expect(
      messages.map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column })),
    ).toStrictEqual([
      { ruleId: 'h/no-throw-in-op', messageId: 'throwInOp', line: 2, column: 41 },
      { ruleId: 'h/no-generic-error', messageId: 'genericError', line: 2, column: 47 },
    ]);
  });

  it('[no-generic-error] an interface named Error in a script does not hide the global', () => {
    expect(
      scriptMessages(lines('interface Error { code: string }', "const failure = Error('x');")),
    ).toStrictEqual([{ messageId: 'genericError', line: 2, column: 17, fatal: undefined }]);
  });

  it('[no-generic-error] [regression] valid, a variable named Error in a script', () => {
    expect(
      scriptMessages(lines('var Error = function () {};', "const made = new Error('x');")),
    ).toStrictEqual([]);
  });

  it('[no-generic-error] [regression] the options schema takes kernelDirs and rejects any other option', () => {
    expect(optionsError('no-generic-error', schemaProbe, [{ allow: ['Error'] }])).toMatch(
      /should NOT have additional properties/,
    );
    expect(optionsError('no-generic-error', schemaProbe, [{ kernelDirs: [''] }])).toMatch(
      /should NOT be shorter than 1 characters/,
    );
    expect(optionsError('no-generic-error', schemaProbe, [])).toBeUndefined();
    expect(optionsError('no-generic-error', schemaProbe, KERNEL_OPTIONS)).toBeUndefined();
  });

  it('[no-generic-error] the rule loads with no options', () => {
    expect(acceptsOptions('no-generic-error', noGenericErrorRule, [])).toBe(true);
  });

  it('[no-generic-error] is registered, at error in recommended, strict and migrate-from-effect, in both oxlint JSON presets, and not in the type-checked tiers', () => {
    expect(rules['no-generic-error']).toBe(noGenericErrorRule);
    expect(rowOf('no-generic-error')?.presets).toStrictEqual([
      'recommended',
      'strict',
      'migrate-from-effect',
    ]);
    for (const name of ['recommended', 'strict', 'migrate-from-effect'] as const)
      expect(presets[name]['@better-effect/no-generic-error'], name).toBe('error');
    const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      expect(Object.keys(presetMap[name] ?? {})).not.toContain('@better-effect/no-generic-error');
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(renderOxlintPreset(name), name).toContain(
        '"@better-effect/no-generic-error": "error"',
      );
      expect(readFileSync(path.join(PRESET_DIR, `${name}.json`), 'utf8'), name).toContain(
        '"@better-effect/no-generic-error": "error"',
      );
    }
  });
});
