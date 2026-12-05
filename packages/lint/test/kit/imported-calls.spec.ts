import { describe, expect, it } from '@rstest/core';
import type { Context, Node } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { defineYagniRule } from '../../src/kit/create-rule.ts';
import { findAll, lintWith } from '../support/parse.ts';

type ImportedCallMatcher = (
  context: Context,
  program: Node,
) => (node: NodeRecord, exportName: string) => boolean;
type ImportedCallsOf = (
  context: Context,
  program: Node,
  exportName: string,
) => readonly NodeRecord[];

const isImportedCallMatcher = (value: unknown): value is ImportedCallMatcher =>
  typeof value === 'function';
const isImportedCallsOf = (value: unknown): value is ImportedCallsOf => typeof value === 'function';

async function loadImportedCallMatcher(): Promise<ImportedCallMatcher> {
  const specifier = new URL('../../src/kit/better-effect-imports.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'importedCallMatcher');
  if (!isImportedCallMatcher(found))
    throw new Error('src/kit/better-effect-imports.ts exports no importedCallMatcher');
  return found;
}

async function loadImportedCallsOf(): Promise<ImportedCallsOf> {
  const specifier = new URL('../../src/kit/better-effect-imports.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'importedCallsOf');
  if (!isImportedCallsOf(found))
    throw new Error('src/kit/better-effect-imports.ts exports no importedCallsOf');
  return found;
}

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

async function listedRetries(...lines: readonly string[]): Promise<readonly string[]> {
  const importedCallsOf = await loadImportedCallsOf();
  const listed: string[] = [];
  let ran = false;
  inspectFile(lines.join('\n'), (context, program) => {
    ran = true;
    for (const call of importedCallsOf(context, program, 'retry')) {
      listed.push(context.sourceCode.getText(call as unknown as Node));
    }
  });
  expect(ran).toBe(true);
  return listed;
}

describe('importedCallMatcher and importedCallsOf', () => {
  it('[IC-01] calls by name, by alias and through a namespace are listed', async () => {
    const listed = await listedRetries(
      `import { retry } from '${SCHEDULE}';`,
      `import { retry as again } from '${SCHEDULE}';`,
      `import * as schedule from '${SCHEDULE}';`,
      'retry(first);',
      'again(second);',
      'schedule.retry(third);',
    );
    expect(listed).toStrictEqual(['retry(first)', 'again(second)', 'schedule.retry(third)']);
  });

  it('[IC-02] other calls are not listed', async () => {
    const shadowed = await listedRetries(
      `import { retry, repeat } from '${SCHEDULE}';`,
      'function f(retry) { retry(first); }',
      'repeat(second);',
    );
    expect(shadowed).toStrictEqual([]);
    const foreign = await listedRetries("import { retry } from './own.ts';", 'retry(third);');
    expect(foreign).toStrictEqual([]);
  });

  it('[IC-03] a file without imports has no such call', async () => {
    expect(await listedRetries('retry(first);')).toStrictEqual([]);
  });

  it('[IC-04] a node that is no call never matches', async () => {
    const importedCallMatcher = await loadImportedCallMatcher();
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

  it('[IC-05] the list keeps source order and puts an outer call before the call inside it', async () => {
    const listed = await listedRetries(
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
