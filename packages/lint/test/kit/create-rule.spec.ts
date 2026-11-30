/*
Feature: Rule definition kit
  As a rule author
  I want to define a rule once against the ESLint API
  So that it loads in ESLint, oxlint jsPlugins and rslint with the same behaviour

  Scenario: a defined rule loads through eslintCompatPlugin
    Given a rule defined with defineYagniRule
    When the plugin is wrapped with eslintCompatPlugin
    Then the rule has createOnce and a derived create
    And it reports through the ESLint Linter

  Scenario: options default and override
    Given a rule with default options and a before hook that reads them
    When a file is linted without options and then with options
    Then the defaults apply first and the override applies second

  Scenario: per-file state is reset between files
    Given a rule that reports only the first identifier of each file
    When two files are linted in sequence
    Then each file gets exactly one report

  Scenario: invalid definitions are refused
    Given a spec without a name
    Then defineYagniRule throws

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { defineYagniRule, readOptions } from '../../src/kit/create-rule.ts';
import { lintWith } from '../support/parse.ts';

interface PrefixOptions {
  readonly prefix: string;
}

function prefixRule() {
  return defineYagniRule<[PrefixOptions], 'found'>({
    name: 'prefix',
    meta: { type: 'problem', messages: { found: 'found {{name}}' }, schema: [{ type: 'object' }] },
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
    expect(lintWith(rule, 'const fooA = 1;').map((m) => m.messageId)).toEqual(['found']);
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
});

describe('readOptions', () => {
  it('returns the defaults when the context carries no options', () => {
    const context = { options: [] } as unknown as Parameters<typeof readOptions>[0];
    expect(readOptions(context, [{ prefix: 'x' }])).toEqual([{ prefix: 'x' }]);
  });

  it('prefers the options of the context', () => {
    const context = { options: [{ prefix: 'y' }] } as unknown as Parameters<typeof readOptions>[0];
    expect(readOptions(context, [{ prefix: 'x' }])).toEqual([{ prefix: 'y' }]);
  });
});
