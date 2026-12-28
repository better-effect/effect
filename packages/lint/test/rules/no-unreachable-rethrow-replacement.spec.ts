import { describe, expect, it } from '@rstest/core';
import {
  DECLARATIONS,
  NOT_OK_GUARD,
  coreImports,
  expectNoSuggestion,
  expectRepaired,
  expectSilent,
  importsOf,
  lines,
  sample,
} from '../support/result-lint.ts';

describe('[no-unreachable-rethrow] the proof holds without the discarded argument', () => {
  it('[NUR-31] [regression] a computed comparison inside the argument is no proof', () => {
    expectSilent(sample("return unreachable(r['kind'] !== 'ok' ? r.kind : 'ok');"));
  });

  it('[NUR-32] [regression] a type predicate inside the argument is no proof', () => {
    expectSilent(sample("return unreachable(isLost(r) ? r.kind : 'ok');"));
  });

  it('[NUR-33] [regression] a short circuit inside the argument is no proof', () => {
    expectSilent(sample("return unreachable((r['kind'] !== 'ok' && r.kind) || 'ok');"));
  });

  it('[NUR-34] [regression] a test of a member chain inside the argument is no proof', () => {
    expectSilent(
      sample("return unreachable(outcome.result['kind'] !== 'ok' ? outcome.result.kind : 'ok');"),
    );
  });

  it('[NUR-35] [regression] an assignment inside the argument is no proof', () => {
    expectSilent(
      sample('let held = other;', 'return unreachable(String((held = lost)).concat(held.kind));'),
    );
  });

  it('[NUR-36] [regression] a stored condition that the argument tests is no proof', () => {
    expectSilent(
      sample("const bad = r.kind !== 'ok';", "return unreachable(bad ? r.kind : 'ok');"),
    );
  });

  it('[NUR-37] [regression] a kind argument after an early return is reported', () => {
    const output = expectRepaired(
      sample("if (r.kind === 'ok') return r.value;", 'return unreachable(r.kind);'),
      'unreachable(r.kind)',
    );
    expect(output).toContain('return panic(causeOf(r));');
  });

  it('[NUR-38] [regression] a kind passed through another call is reported', () => {
    const call = "unreachable('got '.concat(String(r.kind)))";
    expectRepaired(sample("if (r.kind === 'ok') return r.value;", `return ${call};`), call);
  });

  it('[NUR-39] [regression] a kind on the left of a fallback is reported', () => {
    const call = "unreachable(r.kind || 'none')";
    expectRepaired(sample("if (r.kind === 'ok') return r.value;", `return ${call};`), call);
  });

  it('[NUR-40] [regression] a conditional read of the guarded result is reported', () => {
    const call = "unreachable(flag ? r.kind : 'x')";
    expectRepaired(sample(`if (r.kind !== 'ok') return ${call};`, 'return 0;'), call);
  });

  it('[NUR-41] [regression] a conditional read of another result does not use the guard', () => {
    expectSilent(
      sample("if (r.kind !== 'ok') return unreachable(flag ? other.kind : 'x');", 'return 0;'),
    );
  });
});

describe('[no-unreachable-rethrow] the guarded result is visible at the call', () => {
  it('[NUR-42] [regression] a block declaration before the call hides the result', () => {
    expectSilent(
      sample(
        "if (r.kind !== 'ok') {",
        '  const r = 1;',
        '  note(r);',
        "  return unreachable('x');",
        '}',
        'return 0;',
      ),
    );
  });

  it('[NUR-43] [regression] a block declaration after the call hides the result', () => {
    expectSilent(
      sample(
        "if (r.kind !== 'ok') {",
        "  if (busy()) unreachable('x');",
        '  const r = 1;',
        '  note(r);',
        '}',
        'return 0;',
      ),
    );
  });

  it('[NUR-44] [regression] a catch parameter hides the result', () => {
    expectSilent(
      sample(
        "if (r.kind !== 'ok') {",
        '  try {',
        '    note(0);',
        '  } catch (r) {',
        '    note(r);',
        "    return unreachable('x');",
        '  }',
        '}',
        'return 0;',
      ),
    );
  });

  it('[NUR-45] [regression] a later declaration in a switch body hides the result of the switch', () => {
    expectSilent(
      sample(
        'switch (r.kind) {',
        "  case 'defect':",
        "    if (busy()) unreachable('x');",
        '    const r = 1;',
        '    note(r);',
        '    return 1;',
        '  default:',
        '    return 0;',
        '}',
      ),
    );
  });

  it('[NUR-46] [regression] a declaration in an else block hides the result', () => {
    expectSilent(
      sample(
        "if (r.kind === 'ok') {",
        '  return r.value;',
        '} else {',
        '  const r = 1;',
        '  note(r);',
        "  return unreachable('x');",
        '}',
      ),
    );
  });

  it('[NUR-47] [regression] a declaration that hides the root of a member chain hides the result', () => {
    expectSilent(
      sample(
        "if (outcome.result.kind !== 'ok') {",
        '  const outcome = 1;',
        '  note(outcome);',
        "  return unreachable('x');",
        '}',
        'return 0;',
      ),
    );
  });

  it('[NUR-48] [regression] an unrelated declaration keeps the report', () => {
    expectRepaired(
      sample(
        "if (r.kind !== 'ok') {",
        '  const count = 1;',
        '  note(count);',
        "  return unreachable('x');",
        '}',
        'return 0;',
      ),
      "unreachable('x')",
    );
  });
});

describe('[no-unreachable-rethrow] the suggestion imports helpers that hold a value', () => {
  const withImports = (...headers: string[]): string =>
    lines(...headers, DECLARATIONS, NOT_OK_GUARD);

  const RESULT_TYPE = "import type { Result } from '@better-effect/core';";

  it('[NUR-49] [regression] an inline type import of panic is kept and the value gets an alias', () => {
    const output = expectRepaired(
      withImports("import { unreachable, type panic } from '@better-effect/core';"),
      'unreachable(r.kind)',
      { panic: 'panicOp' },
    );
    expect(output).toContain('return panicOp(causeOf(r));');
    expect(coreImports(output)).toStrictEqual([
      'causeOf',
      'panic as panicOp',
      'type panic',
      'unreachable',
    ]);
  });

  it('[NUR-50] [regression] an inline type import of causeOf is kept and the value gets an alias', () => {
    const output = expectRepaired(
      withImports("import { unreachable, type causeOf } from '@better-effect/core';"),
      'unreachable(r.kind)',
      { causeOf: 'causeOfOp' },
    );
    expect(output).toContain('return panic(causeOfOp(r));');
    expect(importsOf(output)).toStrictEqual([
      "import { causeOf as causeOfOp, panic, type causeOf, unreachable } from '@better-effect/core';",
      RESULT_TYPE,
    ]);
  });

  it('[NUR-51] [regression] a separate type import of panic is kept and the value gets an alias', () => {
    const output = expectRepaired(
      withImports(
        "import { unreachable } from '@better-effect/core';",
        "import type { panic } from '@better-effect/core';",
      ),
      'unreachable(r.kind)',
      { panic: 'panicOp' },
    );
    expect(output).toContain('return panicOp(causeOf(r));');
    expect(importsOf(output)).toStrictEqual([
      "import { causeOf, panic as panicOp, unreachable } from '@better-effect/core';",
      "import type { panic } from '@better-effect/core';",
      RESULT_TYPE,
    ]);
  });

  it('[NUR-52] [regression] a renamed type import of panic is not used as a value', () => {
    const output = expectRepaired(
      withImports(
        "import { unreachable } from '@better-effect/core';",
        "import type { panic as crash } from '@better-effect/core';",
      ),
      'unreachable(r.kind)',
    );
    expect(output).toContain('return panic(causeOf(r));');
    expect(importsOf(output)).toStrictEqual([
      "import { causeOf, panic, unreachable } from '@better-effect/core';",
      "import type { panic as crash } from '@better-effect/core';",
      RESULT_TYPE,
    ]);
  });

  it('[NUR-53] [regression] a local value named panic is kept and the import gets an alias', () => {
    const output = expectRepaired(
      withImports(
        "import { unreachable } from '@better-effect/core';",
        'declare const panic: number;',
      ),
      'unreachable(r.kind)',
      { panic: 'panicOp' },
    );
    expect(output).toContain('return panicOp(causeOf(r));');
  });

  it('[NUR-54] [regression] a parameter that hides an imported helper stops the suggestion', () => {
    const code = lines(
      "import { causeOf, panic, unreachable } from '@better-effect/core';",
      DECLARATIONS,
      "export const stop = () => panic(causeOf({ kind: 'failure', error: 1 }));",
      'export const read = (panic: number) => {',
      "  if (r.kind !== 'ok') return unreachable(r.kind);",
      '  return panic;',
      '};',
    );
    expectNoSuggestion(code, 'unreachable(r.kind)');
  });
});

describe('[no-unreachable-rethrow] an excluded inner branch ends the search for a guard', () => {
  const underGuard = (...body: string[]): string =>
    sample("if (r.kind !== 'ok') {", ...body, '}', 'return 0;');

  it('[NUR-55] [regression] a default clause of another switch is not judged by the outer guard', () => {
    expectSilent(underGuard("  switch (flag) { default: return unreachable('x'); }"));
  });

  it('[NUR-56] [regression] an inner test joined with and is not judged by the outer guard', () => {
    expectSilent(underGuard("  if (other.kind !== 'ok' && flag) return unreachable('x');"));
  });

  it('[NUR-57] [regression] an inner test joined with or is not judged by the outer guard', () => {
    expectSilent(underGuard("  if (other.kind !== 'ok' || flag) return unreachable('x');"));
  });

  it('[NUR-105] [regression] an inner test joined with a nullish fallback is not judged by the outer guard', () => {
    expectSilent(
      underGuard(
        '  const choice = flag ? true : undefined;',
        "  if (choice ?? busy()) return unreachable('x');",
      ),
    );
  });

  it('[NUR-58] [regression] a plain inner test that does not name the result is reported', () => {
    expectRepaired(underGuard("  if (flag) return unreachable('x');"), "unreachable('x')");
  });

  it('[NUR-59] [regression] a kind argument in an excluded branch is judged by its type', () => {
    expectRepaired(
      underGuard('  switch (flag) { default: return unreachable(r.kind); }'),
      'unreachable(r.kind)',
    );
  });
});
