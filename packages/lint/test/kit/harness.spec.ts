/*
Feature: Multi-host rule test harness
  As a rule author
  I want one case table to run under the ESLint and the oxlint RuleTester
  So that a rule behaves the same in every host and its fixes settle after one pass

  Scenario: a syntax rule passes its table under both hosts
    Given a dummy rule that renames the identifier foo to bar
    When the same valid and invalid cases run under ESLint and oxlint
    Then both hosts accept them

  Scenario: every fixed output is checked for idempotency
    Given an invalid case whose output is a string
    Then the output is linted again as a valid case
    And a case marked followUp is excluded from that check

  Scenario: a typed table runs only where type information exists
    Given a dummy rule that reports only when a TypeScript program is present
    When the table is marked typed
    Then ESLint runs it with the typed fixture project and oxlint is skipped

Unit tests are generated from this BDD description.
*/
import { defineRule } from '@oxlint/plugins';
import { runRuleCases } from '../harness.ts';

const renameFoo = defineRule({
  meta: {
    type: 'suggestion',
    fixable: 'code',
    messages: { found: 'rename foo' },
    schema: [],
  },
  createOnce(context) {
    return {
      Identifier(node) {
        if (node.name !== 'foo') return;
        context.report({
          node,
          messageId: 'found',
          fix: (fixer) => fixer.replaceText(node, 'bar'),
        });
      },
    };
  },
});

const reportsWhenTyped = defineRule({
  meta: { type: 'problem', messages: { typed: 'program present' }, schema: [] },
  createOnce(context) {
    return {
      Identifier(node) {
        if (context.sourceCode.parserServices['program'] !== undefined) {
          context.report({ node, messageId: 'typed' });
        }
      },
    };
  },
});

runRuleCases(
  'rename-foo',
  renameFoo,
  {
    valid: [{ code: 'const bar = 1;' }],
    invalid: [
      {
        code: 'const foo = 1;',
        errors: [{ messageId: 'found' }],
        output: 'const bar = 1;',
      },
      {
        name: 'two occurrences',
        code: 'foo(foo);',
        errors: [{ messageId: 'found' }, { messageId: 'found' }],
        output: 'bar(bar);',
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'reports-when-typed',
  reportsWhenTyped,
  {
    valid: [{ code: '1;' }],
    invalid: [{ code: 'const x = 1;', errors: [{ messageId: 'typed' }] }],
  },
  { hosts: ['eslint', 'oxlint'], typed: true },
);
