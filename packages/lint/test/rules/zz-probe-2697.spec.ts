import { describe, expect, it } from '@rstest/core';
import {
  IMPORT_CORE,
  STRICT_DIR,
  applied,
  compileErrorsOf,
  expectRepaired,
  expectSilent,
  inRead,
  lines,
  lint,
  sample,
} from '../support/result-lint.ts';

const expectOneEdit = (code: string, dir?: string): void => {
  expect(compileErrorsOf(code, dir)).toStrictEqual([]);
  expect(lint(code, true, dir).map((found) => found.suggestions?.length)).toStrictEqual([1]);
  const output = applied(code, dir);
  expect(compileErrorsOf(output, dir)).toStrictEqual([]);
  expect(lint(output, true, dir)).toStrictEqual([]);
};

describe('probe: initializer reads', () => {
  it.each(['static text', 'text', 'static accessor text'])(
    'a lone failure read in `%s` is silent',
    (member) => {
      expectSilent(
        sample(
          "if (lost.kind !== 'failure') return 0;",
          `return unreachable(String(class Box { ${member} = lost.kind; }));`,
        ),
      );
    },
  );

  it('a checked never read in a static field is silent', () => {
    expectSilent(
      sample(
        "if (lost.kind === 'failure') return 1;",
        "if (lost.kind === 'defect') return 2;",
        "if (lost.kind === 'aborted') return 3;",
        'void (lost satisfies never);',
        'return unreachable(String(class Box { static text = lost.kind; }));',
      ),
    );
  });

  it('a guard still reports a read in a static field', () => {
    const call = 'unreachable(String(class Box { static text = r.kind; }))';
    expectRepaired(sample(`if (r.kind !== 'ok') return ${call};`, 'return 0;'), call);
  });
});

describe('probe: the edit next to a keyword and the names it keeps', () => {
  const RESULT = lines(
    "import type { Result } from '@better-effect/core';",
    'export declare const r: Result<number, string>;',
  );

  const read = (line: string): string => inRead("if (r.kind === 'ok') return r.value;", line);

  it.each([
    'return(unreachable)(r.kind);',
    'throw(unreachable)(r.kind);',
    'return void(unreachable)(r.kind);',
    'return typeof(unreachable)(r.kind);',
  ])('named: %s', (line) => {
    expectOneEdit(lines(IMPORT_CORE, RESULT, read(line)), STRICT_DIR);
  });

  it.each([
    'return(ns.unreachable)(r.kind);',
    'return ns.unreachable(ns.unreachable.name + r.kind);',
  ])('namespace: %s', (line) => {
    expectOneEdit(
      lines("import * as ns from '@better-effect/core';", RESULT, read(line)),
      STRICT_DIR,
    );
  });

  it.each([
    ['{ unreachable }', 'return unreachable(unreachable.name + r.kind);'],
    ['{ causeOf, panic, unreachable }', 'return unreachable(panic.name + causeOf.name + r.kind);'],
    ['{ unreachable as stop }', 'return stop(stop.name + r.kind);'],
  ])('import %s: %s', (names, line) => {
    expectOneEdit(
      lines(`import ${names} from '@better-effect/core';`, RESULT, read(line)),
      STRICT_DIR,
    );
  });
});
