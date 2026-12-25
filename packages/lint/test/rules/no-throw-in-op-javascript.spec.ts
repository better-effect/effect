import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import {
  ADD_FAIL,
  lines,
  rewrite,
  rule,
  throwingOp,
  throwingOps,
  thrown,
} from '../support/no-throw-in-op.ts';
import { eslintMessages } from '../support/options.ts';

const PRELUDE: readonly string[] = [
  "import { NamedError, op } from '@better-effect/core';",
  "class NotFound extends NamedError('NotFound') {}",
  "const id = 'a';",
];

function declared(line: number, column: number, name: string, output: string): ExpectedReport {
  const suggestions = [{ messageId: 'returnFailAndDeclare', output }];
  return { ...thrown(line, column, name, output), suggestions };
}

const plainFail = rewrite(throwingOp("op('find')"), 'fail', ADD_FAIL);
const declaredFail = rewrite(
  throwingOp("op('find')"),
  'fail',
  ["op('find')", "op<{ errors: NotFound }>('find')"],
  ADD_FAIL,
);

const inJavaScript = (id: string, filename: string): InvalidCase => ({
  name: `[${id}] ${filename} is offered returnFail with no type argument`,
  filename,
  ...throwingOps(PRELUDE, [plainFail], thrown),
});

const inTypeScript = (id: string, filename: string): InvalidCase => ({
  name: `[${id}][regression] ${filename} is offered returnFailAndDeclare`,
  filename,
  ...throwingOps(PRELUDE, [declaredFail], declared),
});

const files: InvalidCase[] = [
  inJavaScript('TJ-01', 'src/find.js'),
  inJavaScript('TJ-02', 'src/find.mjs'),
  inJavaScript('TJ-03', 'src/find.cjs'),
  inJavaScript('TJ-04', 'src/find.jsx'),
  inTypeScript('TJ-05', 'src/find.ts'),
  inTypeScript('TJ-06', 'src/find.js.ts'),
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: files },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-throw-in-op with the default ESLint parser', () => {
  it('[TJ-07] the suggestion for an unnamed op in a .js file parses as JavaScript', () => {
    const unnamed = rewrite(
      ['export const find = op()(async () => {', '  throw new NotFound({ id });', '});'],
      'fail',
      ADD_FAIL,
    );
    const source = lines(...PRELUDE, ...unnamed.before);
    const found = eslintMessages({ 'no-throw-in-op': rule }, source, 'src/find.js');
    const offered = found.flatMap((message) => message.suggestions ?? []);
    const outputs = offered.map(
      ({ fix }) => `${source.slice(0, fix.range[0])}${fix.text}${source.slice(fix.range[1])}`,
    );
    for (const output of outputs) {
      expect(eslintMessages({ 'no-throw-in-op': rule }, output, 'src/find.js')).toStrictEqual([]);
    }
    expect(outputs).toStrictEqual([lines(...PRELUDE, ...unnamed.after)]);
  });
});
