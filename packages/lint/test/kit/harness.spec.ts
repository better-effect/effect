import { notImplemented, panic, settleSync } from '@better-effect/kernel';
import { defineRule } from '@oxlint/plugins';
import { expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import { RuleNameError } from '../../src/kit/create-rule.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { eslintRuleOf, runRuleCases, withIdempotency } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';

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

const reportsOnSecondFile = (): YagniRule => {
  let linted = false;
  return defineRule({
    meta: { type: 'problem', messages: { second: 'second file' }, schema: [] },
    createOnce(context) {
      return {
        Program(node) {
          if (linted) context.report({ node, messageId: 'second' });
          linted = true;
        },
      };
    },
  });
};

it('[IH-01] a generated case has the regression tag once and keeps the title of its source case', () => {
  const errors: InvalidCase['errors'] = [{ messageId: 'found' }];
  const { valid } = withIdempotency({
    valid: [],
    invalid: [
      { name: '[XX-01] plain', code: 'foo(1);', errors, output: 'bar(1);' },
      { name: '[XX-02] [regression] tagged', code: 'foo(3);', errors, output: 'bar(3);' },
      { code: 'foo(2);', errors, output: 'bar(2);' },
    ],
  });
  expect(valid.map(({ name }) => name)).toStrictEqual([
    '[regression] idempotent: output of [XX-01] plain',
    'idempotent: output of [XX-02] [regression] tagged',
    '[regression] idempotent: output of foo(2);',
  ]);
});

it('[IH-02] [regression] a generated case keeps the output, the options and the file name', () => {
  const source: InvalidCase = {
    name: '[XX-03] placed',
    code: 'foo(1);',
    errors: [{ messageId: 'found' }],
    output: 'bar(1);',
    options: [{ names: ['foo'] }],
    filename: 'src/placed.ts',
  };
  const { valid, invalid } = withIdempotency({ valid: [], invalid: [source] });
  expect(valid.map(({ code, options, filename }) => ({ code, options, filename }))).toStrictEqual([
    { code: 'bar(1);', options: [{ names: ['foo'] }], filename: 'src/placed.ts' },
  ]);
  expect(invalid).toStrictEqual([source]);
});

function verifyWith(createOnce: () => never): Linter.LintMessage[] {
  const rule = defineRule({
    meta: { type: 'problem', messages: { found: 'unused' }, schema: [] },
    createOnce,
  });
  const config: Linter.Config = {
    plugins: { probe: { rules: { stub: eslintRuleOf('stub', rule) } } },
    rules: { 'probe/stub': 'error' },
  };
  return new Linter().verify('1;', config);
}

function defectOf(createOnce: () => never): unknown {
  const settled = settleSync(() => verifyWith(createOnce));
  return settled.kind === 'defect' ? settled.defect : undefined;
}

it('[IH-03] the eslint host names the NotImplemented error of a stub rule', () => {
  expect(() => verifyWith(notImplemented)).toThrow(
    "Error while loading rule 'probe/stub': NotImplemented: not implemented (RED placeholder)",
  );
});

it('[IH-04] the eslint host keeps a thrown error with a read-only message as the cause', () => {
  const failure = new RuleNameError({ message: 'probe failed' });
  const defect = defectOf(() => panic(failure));
  expect(defect instanceof Error ? defect.cause : undefined).toBe(failure);
});

it('[IH-05] [regression] the eslint host keeps a thrown error with a writable message', () => {
  const failure = new Error('probe failed');
  expect(defectOf(() => panic(failure))).toBe(failure);
});

runRuleCases(
  '[MS-08][regression] a rule factory gives every file a new rule object',
  reportsOnSecondFile,
  { valid: [{ code: '1;' }, { code: '2;' }], invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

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
