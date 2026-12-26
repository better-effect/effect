import { describe, expect, it } from '@rstest/core';
import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord } from '../../src/kit/ast.ts';
import { defineYagniRule } from '../../src/kit/create-rule.ts';
import { findAll, lintWith } from '../support/parse.ts';
import { importedCallMatcher, importedCallsOf } from '../../src/kit/better-effect-imports.ts';

const SCHEDULE = '@better-effect/schedule';

function inspectFile(code: string, inspect: (context: Context, program: Node) => void): void {
  const probe = defineYagniRule<[], 'unused'>({
    name: 'probe',
    meta: { type: 'problem', messages: { unused: 'unused' }, schema: [] },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(program: Node): void {
        inspect(context, program);
      },
    }),
  });
  expect(lintWith(probe, code)).toStrictEqual([]);
}

function listedRetries(...lines: readonly string[]): readonly string[] {
  const listed: string[] = [];
  let ran = false;
  inspectFile(lines.join('\n'), (context, program) => {
    ran = true;
    for (const call of importedCallsOf(context, program, 'retry')) {
      listed.push(context.sourceCode.getText(asNode(call)));
    }
  });
  expect(ran).toBe(true);
  return listed;
}

describe('importedCallMatcher and importedCallsOf', () => {
  it('[IC-01] calls by name, by alias and through a namespace are listed', () => {
    const listed = listedRetries(
      `import { retry } from '${SCHEDULE}';`,
      `import { retry as again } from '${SCHEDULE}';`,
      `import * as schedule from '${SCHEDULE}';`,
      'retry(first);',
      'again(second);',
      'schedule.retry(third);',
    );
    expect(listed).toStrictEqual(['retry(first)', 'again(second)', 'schedule.retry(third)']);
  });

  it('[IC-02] other calls are not listed', () => {
    const shadowed = listedRetries(
      `import { retry, repeat } from '${SCHEDULE}';`,
      'function f(retry) { retry(first); }',
      'repeat(second);',
    );
    expect(shadowed).toStrictEqual([]);
    const foreign = listedRetries("import { retry } from './own.ts';", 'retry(third);');
    expect(foreign).toStrictEqual([]);
  });

  it('[IC-03] a file without imports has no such call', () => {
    expect(listedRetries('retry(first);')).toStrictEqual([]);
  });

  it('[IC-04] a node that is no call never matches', () => {
    const others: boolean[] = [];
    const calls: boolean[] = [];
    inspectFile(
      `import { retry } from '${SCHEDULE}';\nretry(first); const held = retry;`,
      (context, program) => {
        const matches = importedCallMatcher(context, program);
        others.push(matches(asRecord(program), 'retry'));
        for (const node of findAll(program, (found) => asRecord(found)['type'] === 'Identifier')) {
          if (context.sourceCode.getText(node) === 'retry') {
            others.push(matches(asRecord(node), 'retry'));
          }
        }
        for (const node of findAll(
          program,
          (found) => asRecord(found)['type'] === 'CallExpression',
        )) {
          calls.push(matches(asRecord(node), 'retry'));
        }
      },
    );
    expect(others.length).toBeGreaterThanOrEqual(3);
    expect(others).not.toContain(true);
    expect(calls).toStrictEqual([true]);
  });

  it('[IC-05] the list keeps source order and puts an outer call before the call inside it', () => {
    const listed = listedRetries(
      `import { retry } from '${SCHEDULE}';`,
      'retry(first); retry(second); retry(retry(inner));',
    );
    expect(listed).toStrictEqual([
      'retry(first)',
      'retry(second)',
      'retry(retry(inner))',
      'retry(inner)',
    ]);
  });
});
