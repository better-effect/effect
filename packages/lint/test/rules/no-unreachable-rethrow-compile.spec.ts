import { describe, expect, it } from '@rstest/core';
import {
  IMPORT_CORE,
  LOST_KINDS,
  STRICT_DIR,
  expectNoSuggestion,
  expectRepaired,
  expectSilent,
  importsOf,
  inRead,
  lines,
  sample,
} from '../support/result-lint.ts';

describe('[no-unreachable-rethrow] a name that holds a part of the result can narrow it', () => {
  const STORED = "const failed = r.kind === 'failure';";

  const underGuard = (before: string, ...body: string[]): string =>
    sample(before, "if (r.kind !== 'ok') {", ...body, '}', 'return 0;');

  it('[NUR-60] [regression] a stored failure test leaves only a failure at the read', () => {
    expectSilent(underGuard(STORED, 'if (failed) return unreachable(flag ? r.kind : r.error);'));
  });

  it('[NUR-61] [regression] a stored failure test before a plain message is not reported', () => {
    expectSilent(underGuard(STORED, "if (failed) return unreachable('x');"));
  });

  it('[NUR-62] [regression] a test of a destructured kind before a plain message is not reported', () => {
    expectSilent(
      underGuard('const { kind } = r;', "if (kind === 'failure') return unreachable('x');"),
    );
  });

  it('[NUR-63] [regression] stored tests that handle every kind leave nothing to report', () => {
    expectSilent(
      underGuard(
        lines(STORED, "const broken = r.kind === 'defect';", "const ended = r.kind === 'aborted';"),
        'if (failed) return 1;',
        'if (broken) return 2;',
        'if (ended) return 3;',
        'return unreachable(String(r satisfies never));',
      ),
    );
  });

  it('[NUR-64] [regression] a return on a stored test leaves two kinds at the read', () => {
    const call = "unreachable(flag ? r.kind : 'x')";
    expectRepaired(underGuard(STORED, 'if (failed) return 1;', `return ${call};`), call, {
      kinds: LOST_KINDS,
    });
  });

  it('[NUR-65] [regression] a return on a stored test before a plain message is not reported', () => {
    expectSilent(underGuard(STORED, 'if (failed) return 1;', "return unreachable('x');"));
  });

  it('[NUR-66] [regression] a test that is stored in two steps is not reported', () => {
    expectSilent(
      underGuard(
        lines(STORED, 'const both = failed && flag;'),
        "if (both) return unreachable('x');",
      ),
    );
  });

  it('[NUR-67] [regression] a name that is destructured beside the result is not reported', () => {
    expectSilent(
      sample(
        "type Open = { readonly tag: 'open'; readonly held: Result<number, string> };",
        "type Shut = { readonly tag: 'shut'; readonly held: { readonly kind: 'failure'; readonly error: string } };",
        'const { tag, held } = note as unknown as Open | Shut;',
        "if (held.kind !== 'ok') {",
        "  if (tag === 'shut') return unreachable('x');",
        '}',
        'return 0;',
      ),
    );
  });

  it('[NUR-68] [regression] a conditional read after an early return is reported', () => {
    const call = "unreachable(flag ? r.kind : 'x')";
    expectRepaired(sample("if (r.kind === 'ok') return r.value;", `return ${call};`), call);
  });

  it('[NUR-69] [regression] a read behind a test of the result is reported by the guard', () => {
    const call = "unreachable(isLost(r) ? r.kind : 'x')";
    expectRepaired(sample(`if (r.kind !== 'ok') return ${call};`, 'return 0;'), call);
  });

  it('[NUR-106] [regression] a read behind a test of another result does not use the guard', () => {
    expectSilent(
      sample(
        "if (r.kind !== 'ok') return unreachable(isLost(other) ? other.kind : 'x');",
        'return 0;',
      ),
    );
  });

  it('[NUR-107] [regression] the first settled read counts, not the first or the last read', () => {
    const call = "unreachable((isLost(other) ? other.kind : 'x') + r.kind + lost.kind)";
    expectRepaired(sample("if (r.kind !== 'aborted') return 0;", `return ${call};`), call, {
      kinds: 'aborted',
    });
  });

  it('[NUR-70] [regression] a result behind an optional chain is not reported', () => {
    expectSilent(
      sample(
        'const maybe = flag ? outcome : undefined;',
        "if (maybe?.result.kind === 'ok') return 0;",
        'return unreachable(maybe?.result.kind);',
      ),
    );
  });
});

describe('[no-unreachable-rethrow] the suggestion compiles where unused names are errors', () => {
  const strict = { dir: STRICT_DIR };

  const RESULT = lines(
    "import type { Result } from '@better-effect/core';",
    'export declare const r: Result<number, string>;',
  );

  const STOP = "export const stop = () => panic(causeOf({ kind: 'failure', error: 1 }));";

  const guarded = (call: string): string =>
    inRead(`if (r.kind !== 'ok') return ${call};`, 'return r.value;');

  it('[NUR-71] [regression] the last use of unreachable takes its import away', () => {
    const output = expectRepaired(
      lines(IMPORT_CORE, RESULT, guarded('unreachable(r.kind)')),
      'unreachable(r.kind)',
      strict,
    );
    expect(output).toContain("import { panic, causeOf } from '@better-effect/core';");
  });

  it('[NUR-72] [regression] the last use of a renamed kernel import takes its import away', () => {
    const output = expectRepaired(
      lines(
        "import { unreachable as halt } from '@better-effect/kernel';",
        RESULT,
        guarded('halt(r.kind)'),
      ),
      'halt(r.kind)',
      strict,
    );
    expect(output).toContain("import { panic, causeOf } from '@better-effect/kernel';");
  });

  it('[NUR-73] [regression] a type import beside the removed import stays', () => {
    const output = expectRepaired(
      lines(
        "import { unreachable, type panic } from '@better-effect/core';",
        RESULT,
        'export type Crash = typeof panic;',
        guarded('unreachable(r.kind)'),
      ),
      'unreachable(r.kind)',
      { ...strict, panic: 'panicOp' },
    );
    expect(output).toContain(
      "import { panic as panicOp, causeOf, type panic } from '@better-effect/core';",
    );
  });

  it('[NUR-74] [regression] the import goes away when both helpers are imported beside it', () => {
    for (const names of ['causeOf, panic, unreachable', 'causeOf, unreachable, panic']) {
      const output = expectRepaired(
        lines(
          `import { ${names} } from '@better-effect/core';`,
          RESULT,
          STOP,
          guarded('unreachable(r.kind)'),
        ),
        'unreachable(r.kind)',
        strict,
      );
      expect(output, names).toContain("import { causeOf, panic } from '@better-effect/core';");
    }
  });

  it('[NUR-75] [regression] an import statement that only gave unreachable goes away', () => {
    const output = expectRepaired(
      lines(
        IMPORT_CORE,
        "import { causeOf, panic } from '@better-effect/kernel';",
        RESULT,
        STOP,
        guarded('unreachable(r.kind)'),
      ),
      'unreachable(r.kind)',
      strict,
    );
    expect(importsOf(output)).toStrictEqual([
      "import { causeOf, panic } from '@better-effect/kernel';",
      "import type { Result } from '@better-effect/core';",
    ]);
  });

  it('[NUR-76] [regression] a second use of unreachable keeps the import', () => {
    const output = expectRepaired(
      lines(
        IMPORT_CORE,
        RESULT,
        "export const never = () => unreachable('other');",
        guarded('unreachable(r.kind)'),
      ),
      'unreachable(r.kind)',
      strict,
    );
    expect(output).toContain("import { unreachable, panic, causeOf } from '@better-effect/core';");
  });

  it('[NUR-77] [regression] a namespace import stays', () => {
    const code = lines(
      "import * as ns from '@better-effect/core';",
      RESULT,
      guarded('ns.unreachable(r.kind)'),
    );
    const output = expectRepaired(code, 'ns.unreachable(r.kind)', {
      ...strict,
      panic: 'ns.panic',
      causeOf: 'ns.causeOf',
    });
    expect(importsOf(output)).toStrictEqual(importsOf(code));
    expect(output).toContain('return ns.panic(ns.causeOf(r));');
  });

  it('[NUR-78] [regression] no suggestion when the message holds the only read of a parameter', () => {
    const call = 'unreachable(label + r.kind)';
    const code = lines(
      IMPORT_CORE,
      RESULT,
      'export const read = (label: string) => {',
      `  if (r.kind !== 'ok') return ${call};`,
      '  return r.value;',
      '};',
    );
    expectNoSuggestion(code, call, STRICT_DIR);
  });

  it('[NUR-79] [regression] no suggestion when the message holds the only read of a local', () => {
    const call = 'unreachable(label + r.kind)';
    const code = lines(IMPORT_CORE, RESULT, "const label = 'x';", guarded(call));
    expectNoSuggestion(code, call, STRICT_DIR);
  });

  it('[NUR-80] [regression] a local of the message that is read elsewhere does not stop the suggestion', () => {
    const call = 'unreachable(label + r.kind)';
    const code = lines(
      IMPORT_CORE,
      RESULT,
      "const label = 'x';",
      'export const size = label.length;',
      guarded(call),
    );
    expectRepaired(code, call, strict);
  });
});

describe('[no-unreachable-rethrow] causeOf accepts every kind that is left', () => {
  const readOf = (type: string, ...body: string[]): string =>
    lines(IMPORT_CORE, `declare const r: ${type};`, inRead(...body));

  const DEFECT = "{ readonly kind: 'defect'; readonly defect: unknown }";

  it('[NUR-81] [regression] a member that causeOf does not accept is not reported', () => {
    const types = [
      `{ readonly kind: 'failure' } | ${DEFECT}`,
      `{ readonly kind: 'failure'; readonly error?: string } | ${DEFECT}`,
      "{ readonly kind: 'defect'; readonly defect?: unknown }",
      "{ readonly kind: 'aborted'; readonly reason?: unknown }",
      "{ readonly kind: 'defect'; readonly defect: unknown; readonly errors: number }",
    ];
    for (const type of types) expectSilent(readOf(type, 'return unreachable(r.kind);'));
  });

  it('[NUR-82] [regression] a defect member with no defect is not reported', () => {
    expectSilent(readOf("{ readonly kind: 'defect' }", 'return unreachable(r.kind);'));
  });

  it('[NUR-83] [regression] a union of other types that causeOf accepts is reported', () => {
    expectRepaired(
      readOf(
        "{ kind: 'failure'; error: number } | { kind: 'defect'; defect: string }",
        'return unreachable(r.kind);',
      ),
      'unreachable(r.kind)',
      { kinds: 'failure, defect' },
    );
  });

  it('[NUR-84] [regression] a member that is handled before the call is not checked', () => {
    expectRepaired(
      readOf(
        `{ readonly kind: 'failure' } | ${DEFECT}`,
        "if (r.kind === 'failure') return 0;",
        'return unreachable(r.kind);',
      ),
      'unreachable(r.kind)',
      { kinds: 'defect' },
    );
  });
});
