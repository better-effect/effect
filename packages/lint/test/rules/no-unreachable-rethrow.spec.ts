import { describe, expect, it } from '@rstest/core';
import {
  ALL_KINDS,
  DECLARATIONS,
  LOST_KINDS,
  NOT_OK_GUARD,
  applied,
  coreImports,
  inRead,
  lines,
  lint,
  moduleOf,
  reportOf,
  reportsOf,
} from '../support/result-lint.ts';

const inSwitch = (...clauses: string[]): string => inRead('switch (r.kind) {', ...clauses, '}');

describe('[no-unreachable-rethrow] the rule reports unreachable that rethrows a result', () => {
  it('[NUR-01] [regression] the false branch of a failure test is reported with the kinds defect and aborted', () => {
    const code = moduleOf(
      inRead(
        "if (r.kind === 'ok') return r.value;",
        "return r.kind === 'failure' ? fail(r.error) : unreachable(r.kind);",
      ),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf('unreachable(r.kind)', LOST_KINDS)]);
  });

  it('[NUR-02] [regression] a not-ok guard that passes the kind is reported with the three kinds', () => {
    expect(reportsOf(moduleOf(NOT_OK_GUARD))).toStrictEqual([
      reportOf('unreachable(r.kind)', ALL_KINDS),
    ]);
  });

  it('[NUR-03] [regression] a not-ok guard with a plain message is reported', () => {
    const code = moduleOf(
      inRead("if (r.kind !== 'ok') return unreachable('expected ok');", 'return r.value;'),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf("unreachable('expected ok')", ALL_KINDS)]);
  });

  it('[NUR-04] [regression] a test helper that names the kind in a template is reported', () => {
    const call = `unreachable(\`expected ok, got \${result.kind}\`)`;
    const code = moduleOf(
      'export const valueOf = (result: Result<number, string>) =>',
      `  result.kind === 'ok' ? result.value : ${call};`,
    );
    expect(reportsOf(code)).toStrictEqual([reportOf(call, ALL_KINDS, 'result')]);
  });

  it('[NUR-05] [regression] a case clause for a defect is reported with that kind', () => {
    const code = moduleOf(
      inSwitch(
        "case 'ok': return r.value;",
        "case 'failure': return fail(r.error);",
        "case 'defect': return unreachable('boom');",
        "case 'aborted': return 0;",
      ),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf("unreachable('boom')", 'defect')]);
  });

  it('[NUR-06] [regression] a result held in a member chain is named in the message', () => {
    const call = 'unreachable(outcome.result.kind)';
    const code = moduleOf(
      'declare const outcome: { readonly result: Result<number, string> };',
      inRead(`if (outcome.result.kind !== 'ok') return ${call};`, 'return 0;'),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf(call, ALL_KINDS, 'outcome.result')]);
  });

  it('[NUR-07] [regression] a kernel import, a renamed import and a namespace import are judged', () => {
    const variants = [
      ["import { unreachable } from '@better-effect/kernel';", 'unreachable(r.kind)'],
      ["import { unreachable as stop } from '@better-effect/core';", 'stop(r.kind)'],
      ["import * as ns from '@better-effect/core';", 'ns.unreachable(r.kind)'],
    ] as const;
    for (const [header, call] of variants) {
      const code = lines(
        header,
        DECLARATIONS,
        inRead(`if (r.kind !== 'ok') return ${call};`, 'return r.value;'),
      );
      expect(reportsOf(code), header).toStrictEqual([reportOf(call, ALL_KINDS)]);
    }
  });

  it('[NUR-08] [regression] the message holds the remaining kinds and the result expression', () => {
    expect(lint(moduleOf(NOT_OK_GUARD)).map((found) => found.message)).toStrictEqual([
      '`unreachable(...)` runs here for a result of kind failure, defect, aborted, so the real cause is replaced by an `UnreachableError`. Fix: call `panic(causeOf(r))` to throw the original value',
    ]);
  });

  it('[NUR-22] [regression] a case group of defect and aborted is reported with both kinds', () => {
    const code = moduleOf(
      inSwitch(
        "case 'ok': return r.value;",
        "case 'failure': return fail(r.error);",
        "case 'defect':",
        "case 'aborted': return unreachable('x');",
      ),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf("unreachable('x')", LOST_KINDS)]);
  });

  it('[NUR-30] [regression] the last else of a chain of kind tests is reported with the kinds that are left', () => {
    const code = moduleOf(
      inRead(
        "if (r.kind === 'ok') return r.value;",
        "else if (r.kind === 'failure') return fail(r.error);",
        "else return unreachable('x');",
      ),
    );
    expect(reportsOf(code)).toStrictEqual([reportOf("unreachable('x')", LOST_KINDS)]);
  });
});

describe('[no-unreachable-rethrow] the suggestion throws the cause of the result', () => {
  it('[NUR-09] [regression] the suggestion writes panic of the cause and imports both names', () => {
    const output = applied(moduleOf(NOT_OK_GUARD));
    expect(output).toContain('return panic(causeOf(r));');
    expect(coreImports(output)).toStrictEqual(['causeOf', 'panic', 'unreachable']);
  });

  it('[NUR-10] [regression] the suggestion uses the local names that the file already imports', () => {
    const header =
      "import { causeOf as why, panic as crash, unreachable } from '@better-effect/core';";
    const output = applied(lines(header, DECLARATIONS, NOT_OK_GUARD));
    expect(output).toContain('return crash(why(r));');
    expect(coreImports(output)).toStrictEqual(['causeOf as why', 'panic as crash', 'unreachable']);
  });

  it('[NUR-11] [regression] a namespace import gets one suggestion through the namespace and no fix', () => {
    const code = lines(
      "import * as ns from '@better-effect/core';",
      DECLARATIONS,
      inRead("if (r.kind !== 'ok') return ns.unreachable(r.kind);", 'return r.value;'),
    );
    const found = lint(code).map(({ fix, suggestions }) => ({
      fix,
      suggestions: suggestions?.map(({ messageId, desc }) => ({ messageId, desc })),
    }));
    expect(found).toStrictEqual([
      {
        fix: undefined,
        suggestions: [
          {
            messageId: 'panicWithCause',
            desc: 'The call throws an `UnreachableError` in place of the cause of the result. Fix: replace it with `panic(causeOf(r))`',
          },
        ],
      },
    ]);
    expect(applied(code)).toContain('return ns.panic(ns.causeOf(r));');
  });
});

describe('[no-unreachable-rethrow] the rule is silent where it has no proof', () => {
  it('[NUR-12] [regression] a default clause after the four kinds is not reported', () => {
    const code = moduleOf(
      inSwitch(
        "case 'ok': return r.value;",
        "case 'failure': return fail(r.error);",
        "case 'defect': return 1;",
        "case 'aborted': return 2;",
        'default: return unreachable(r.kind);',
      ),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-13] [regression] unreachable with no result near it is not reported', () => {
    const code = moduleOf('export const stop = (): never => unreachable();');
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-14] [regression] a union with another kind is not reported', () => {
    const code = moduleOf(
      "declare const end: { readonly kind: 'go' } | { readonly kind: 'stop' };",
      "declare const mixed: Result<number, string> | { readonly kind: 'go' };",
      "export const first = () => (end.kind !== 'go' ? unreachable(end.kind) : 0);",
      "export const second = () => (mixed.kind !== 'ok' ? unreachable(mixed.kind) : 0);",
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-15] [regression] a remainder that holds only a failure is not reported', () => {
    const code = moduleOf(
      inRead(
        "if (r.kind === 'ok') return r.value;",
        "if (r.kind === 'defect' || r.kind === 'aborted') return 0;",
        'return unreachable(r.kind);',
      ),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-16] [regression] a local function named unreachable is not judged', () => {
    const code = lines(
      DECLARATIONS,
      'declare const unreachable: (value: string) => never;',
      NOT_OK_GUARD,
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-17] [regression] a value of type any, unknown or a type parameter is not reported', () => {
    const code = moduleOf(
      'declare const loose: any;',
      'declare const hidden: unknown;',
      "export const first = () => (loose.kind !== 'ok' ? unreachable(loose.kind) : 0);",
      'export const second = () => unreachable(hidden.kind);',
      'export const third = <T>(value: T) => unreachable(value.kind);',
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-18] [regression] a run without type information reports nothing and does not throw', () => {
    expect(lint(moduleOf(NOT_OK_GUARD), false)).toStrictEqual([]);
  });

  it('[NUR-19] [regression] a computed read, a call result and a guard outside a function are not judged', () => {
    const code = moduleOf(
      'declare const load: () => Result<number, string>;',
      'export const first = () => {',
      "  if (r.kind === 'ok') return r.value;",
      "  return unreachable(r['kind']);",
      '};',
      'export const second = () => {',
      "  if (load().kind !== 'ok') return unreachable(load().kind);",
      '  return 0;',
      '};',
      'export const third = () => {',
      "  if (r.kind !== 'ok') return () => unreachable('x');",
      '  return () => r.value;',
      '};',
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-20] [regression] a last call after a return for each kind is not reported', () => {
    const code = moduleOf(
      inRead(
        "if (r.kind !== 'ok') {",
        "  if (r.kind === 'failure') return fail(r.error);",
        "  if (r.kind === 'defect') return 1;",
        "  if (r.kind === 'aborted') return 2;",
        "  return unreachable('every kind is handled');",
        '}',
        'return r.value;',
      ),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-21] [regression] a case group that holds ok is not reported', () => {
    const code = moduleOf(inSwitch("case 'ok':", "case 'defect': return unreachable('x');"));
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-23] [regression] a call after an early return that names no kind is not reported', () => {
    const code = moduleOf(
      inRead("if (r.kind === 'ok') return r.value;", "return unreachable('expected ok');"),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-24] [regression] a test joined with and is not judged', () => {
    const code = moduleOf(
      'declare const strict: boolean;',
      inRead("if (r.kind !== 'ok' && strict) return unreachable('x');", 'return 0;'),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-25] [regression] a test joined with or is not judged', () => {
    const code = moduleOf(
      'declare const force: boolean;',
      inRead("if (r.kind !== 'ok' || force) return unreachable('x');", 'return 0;'),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-26] [regression] an inner test that names the result stops the guard form', () => {
    const code = moduleOf(
      'declare const isLate: (value: unknown) => boolean;',
      inRead(
        "if (r.kind !== 'ok') {",
        "  if (isLate(r)) return unreachable('x');",
        '}',
        'return 0;',
      ),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-27] [regression] a loop between the guard and the call stops the guard form', () => {
    const code = moduleOf(
      'declare const busy: () => boolean;',
      inRead("if (r.kind !== 'ok') {", "  while (busy()) unreachable('x');", '}', 'return 0;'),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-28] [regression] a case clause that can fall into the group is not reported', () => {
    const code = moduleOf(
      'declare const note: () => void;',
      inSwitch("case 'ok': note();", "case 'defect': return unreachable('x');"),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-29] [regression] a default clause with a message that a defect still reaches is not reported', () => {
    const code = moduleOf(
      inSwitch(
        "case 'ok': return r.value;",
        "case 'failure': return fail(r.error);",
        "case 'aborted': return 0;",
        "default: return unreachable('x');",
      ),
    );
    expect(reportsOf(code)).toStrictEqual([]);
  });
});
