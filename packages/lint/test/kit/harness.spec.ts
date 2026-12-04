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
