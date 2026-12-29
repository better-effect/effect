import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import {
  RULE_NAME_MISSING,
  RuleNameError,
  defineYagniRule,
  readOptions,
} from '../../src/kit/create-rule.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { guideURL } from '../../src/mapping.ts';
import { explicitReturnTypeRule } from '../../src/rules/explicit-return-type.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noHandRolledCacheRule } from '../../src/rules/no-hand-rolled-cache.ts';
import { noIoOutsideOpRule } from '../../src/rules/no-io-outside-op.ts';
import { noMixedBreakersRule } from '../../src/rules/no-mixed-breakers.ts';
import { noMixedRateLimitersRule } from '../../src/rules/no-mixed-rate-limiters.ts';
import { noEffectImportRule } from '../../src/rules/no-effect-import.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';
import { noRawLibraryCallRule } from '../../src/rules/no-raw-library-call.ts';
import { noRepoPathsRule } from '../../src/rules/no-repo-paths.ts';
import { noUndeclaredUseRule } from '../../src/rules/no-undeclared-use.ts';
import { noWireDepsRule } from '../../src/rules/no-wire-deps.ts';
import { suggestExtractRule } from '../../src/rules/suggest-extract.ts';
import { optionsContextOf } from '../support/fakes.ts';
import { lintWith } from '../support/parse.ts';

interface PrefixOptions {
  readonly prefix: string;
}

const PROBE: unique symbol = Symbol('probe');
const OWN_URL = 'https://example.test/own-url';
const RULE_NAME = 'prefix';
const FOUND_CODE = 'const fooA = 1;';
const ESLINT_READY_RULES = Object.freeze({
  explicitReturnTypeRule,
  forwardSignalRule,
  migrateConcurrencyRule,
  migrateErrorHandlingRule,
  noDuplicateErrorNameRule,
  noFloatingOpRule,
  noHandRolledCacheRule,
  noIoOutsideOpRule,
  noMixedBreakersRule,
  noMixedRateLimitersRule,
  noNameClassMismatchRule,
  noRawLibraryCallRule,
  noRepoPathsRule,
  noUndeclaredUseRule,
  noWireDepsRule,
  suggestExtractRule,
});

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

function frozenTargets(rule: YagniRule): readonly object[] {
  const targets = [rule, rule.meta, rule.meta?.docs].filter(isObject);
  expect(targets).toHaveLength(3);
  return targets;
}

const secondPass = (rule: YagniRule): void => {
  eslintCompatPlugin({ meta: { name: 'second-pass' }, rules: { [RULE_NAME]: rule } });
};

function prefixRule(url?: string) {
  return defineYagniRule<[PrefixOptions], 'found'>({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      messages: { found: 'found {{name}}' },
      schema: [{ type: 'object' }],
      ...(url === undefined ? {} : { docs: { url } }),
    },
    defaultOptions: [{ prefix: 'foo' }],
    createOnce(context) {
      let prefix = 'foo';
      return {
        before() {
          prefix = readOptions<[PrefixOptions]>(context, [{ prefix: 'foo' }])[0].prefix;
        },
        Identifier(node) {
          if (node.name.startsWith(prefix)) {
            context.report({ node, messageId: 'found', data: { name: node.name } });
          }
        },
      };
    },
  });
}

describe('defineYagniRule', () => {
  it('produces a rule with createOnce that reports through ESLint', () => {
    const rule = prefixRule();
    expect(typeof rule).toBe('object');
    expect(lintWith(rule, 'const fooA = 1;').map((m) => m.messageId)).toStrictEqual(['found']);
  });

  it('uses default options and then the overriding options', () => {
    const rule = prefixRule();
    expect(lintWith(rule, 'const fooA = 1; const barB = 2;')).toHaveLength(1);
    expect(lintWith(rule, 'const fooA = 1; const barB = 2;', [{ prefix: 'bar' }])).toHaveLength(1);
    expect(lintWith(rule, 'const fooA = 1;', [{ prefix: 'bar' }])).toHaveLength(0);
  });

  it('resets per-file state in before', () => {
    const rule = defineYagniRule<[], 'first'>({
      name: 'first-only',
      meta: { type: 'problem', messages: { first: 'first' }, schema: [] },
      defaultOptions: [],
      createOnce(context) {
        let seen = false;
        return {
          before() {
            seen = false;
          },
          Identifier(node) {
            if (seen) return;
            seen = true;
            context.report({ node, messageId: 'first' });
          },
        };
      },
    });
    expect(lintWith(rule, 'const a = b;')).toHaveLength(1);
    expect(lintWith(rule, 'const c = d;')).toHaveLength(1);
  });

  it('throws for a spec without a name', () => {
    expect(() =>
      defineYagniRule({
        name: '',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      }),
    ).toThrow(/name/);
  });

  it('[CR-01] defineYagniRule throws a RuleNameError for a spec without a name (invalid)', () => {
    const nameless = () =>
      defineYagniRule({
        name: '',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      });
    expect(nameless).toThrow(RuleNameError);
    expect(nameless).toThrow(RULE_NAME_MISSING);
    expect(nameless).toThrow(expect.objectContaining({ name: 'RuleNameError' }));
  });

  it('[RN-01] defineYagniRule returns a rule for a rule name (valid)', () => {
    expect(prefixRule()).toBeDefined();
  });

  it('[RN-03] defineYagniRule accepts a name of spaces (exceptional)', () => {
    const spaces = () =>
      defineYagniRule({
        name: '  ',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      });
    expect(spaces).not.toThrow();
  });
});

describe('defineYagniRule returns a finished frozen rule', () => {
  it('[MR-02] freezes the rule, its meta and its docs, and attaches create', () => {
    const rule = prefixRule();
    expect(frozenTargets(rule).every((target) => Object.isFrozen(target))).toBe(true);
    expect(typeof rule.create).toBe('function');
  });

  it('[MR-02] a write to the rule, its meta or its docs throws a TypeError (invalid)', () => {
    const targets = frozenTargets(prefixRule());
    expect(targets).not.toHaveLength(0);
    for (const target of targets) {
      expect(() => Object.assign(target, { [PROBE]: true })).toThrow(TypeError);
    }
  });

  it('[MR-03] a second pass through eslintCompatPlugin leaves create as it was and does not throw', () => {
    const rule = prefixRule();
    const before = rule.create;
    expect(typeof before).toBe('function');
    expect(() => {
      secondPass(rule);
    }).not.toThrow();
    expect(rule.create).toBe(before);
  });

  it('[MR-03][regression] the rule reports the same diagnostics after the second pass', () => {
    const rule = prefixRule();
    const before = lintWith(rule, FOUND_CODE).map((m) => m.messageId);
    secondPass(rule);
    expect(lintWith(rule, FOUND_CODE).map((m) => m.messageId)).toStrictEqual(before);
    expect(before).toStrictEqual(['found']);
  });

  it('[MR-04][regression] the default docs url is the guide url of the rule, and a given url is kept', () => {
    expect(prefixRule().meta?.docs?.url).toBe(guideURL(`rule-${RULE_NAME}`));
    expect(prefixRule(OWN_URL).meta?.docs?.url).toBe(OWN_URL);
  });
});

describe('rule messages and defaults', () => {
  it('[CR-4640-1] an omitted message map for no-effect-import uses the catalogue row @DL-427', () => {
    const name = 'no-effect-import';
    const rule = defineYagniRule<[], 'effectImport'>({
      name,
      meta: { type: 'problem' },
      createOnce: () => ({}),
    });

    expect(rule.meta?.messages).toStrictEqual(messagesOf(name));
    expect(rule.meta?.messages?.['effectImport']).toBeDefined();
  });

  it('[CR-4640-2] [regression] an explicit message map for no-effect-import wins @DL-427', () => {
    const messages = { effectImport: 'custom message' };
    const rule = defineYagniRule<[], 'effectImport'>({
      name: 'no-effect-import',
      meta: { type: 'problem', messages },
      createOnce: () => ({}),
    });
    const empty: Record<string, string> = {};
    const emptyRule = defineYagniRule<[], never>({
      name: 'no-effect-import',
      meta: { type: 'problem', messages: empty },
      createOnce: () => ({}),
    });

    expect(rule.meta?.messages).toBe(messages);
    expect(rule.meta?.messages).toStrictEqual({ effectImport: 'custom message' });
    expect(emptyRule.meta?.messages).toBe(empty);
    expect(emptyRule.meta?.messages).toStrictEqual({});
  });

  it('[CR-4640-3] an unknown rule without messages throws a RuleNameError @DL-427', () => {
    const create = () =>
      defineYagniRule<[], 'missing'>({
        name: 'missing-catalogue-rule',
        meta: { type: 'problem' },
        createOnce: () => ({}),
      });

    expect(create).toThrow(RuleNameError);
    expect(create).toThrow('no catalogue row for missing-catalogue-rule');
  });

  it('[CR-4640-4] [regression] an explicit empty message map allows an unknown rule @DL-427', () => {
    const messages: Record<string, string> = {};
    const rule = defineYagniRule<[], never>({
      name: 'missing-catalogue-rule',
      meta: { type: 'problem', messages },
      createOnce: () => ({}),
    });

    expect(rule.meta?.messages).toBe(messages);
  });

  it('[CR-4640-5] [regression] no-effect-import keeps its full rule metadata @DL-427', () => {
    expect(noEffectImportRule.meta).toStrictEqual({
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: { aliases: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report every way a file can still import Effect.',
        url: guideURL('rule-no-effect-import'),
      },
      messages: messagesOf('no-effect-import'),
    });
  });

  it('[CR-4640-6] [regression] no-effect-import resets omitted alias options between files @DL-427', () => {
    const code = [
      "import { Effect } from 'effect';",
      "import { VendorEffect } from '@/vendor/effect';",
      'export const keep = [Effect, VendorEffect];',
    ].join('\n');
    const message = noEffectImportRule.meta?.messages?.['effectImport'];
    const reports = (options?: unknown[]) =>
      lintWith(noEffectImportRule, code, options).map(
        ({ messageId, line, column, message: text }) => ({
          messageId,
          message: text,
          line,
          column,
        }),
      );
    const expected = (line: number, column: number) => ({
      messageId: 'effectImport',
      message,
      line,
      column,
    });

    expect(reports()).toStrictEqual([expected(1, 24)]);
    expect(reports([{ aliases: ['@/vendor/effect'] }])).toStrictEqual([
      expected(1, 24),
      expected(2, 30),
    ]);
    expect(reports()).toStrictEqual([expected(1, 24)]);
  });
});

describe('the rules that are ready for ESLint', () => {
  it('[MR-4639-1] [regression] each rule is frozen and has a create and a createOnce function', () => {
    for (const [name, rule] of Object.entries(ESLINT_READY_RULES)) {
      expect(typeof rule.create, name).toBe('function');
      expect('createOnce' in rule && typeof rule.createOnce, name).toBe('function');
      expect(Object.isFrozen(rule), name).toBe(true);
    }
  });
});

describe('readOptions', () => {
  it('returns the defaults when the context carries no options', () => {
    const context = optionsContextOf([]);
    expect(readOptions(context, [{ prefix: 'x' }])).toStrictEqual([{ prefix: 'x' }]);
  });

  it('prefers the options of the context', () => {
    const context = optionsContextOf([{ prefix: 'y' }]);
    expect(readOptions(context, [{ prefix: 'x' }])).toStrictEqual([{ prefix: 'y' }]);
  });
});
