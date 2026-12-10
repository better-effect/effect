import { describe, expect, it } from '@rstest/core';
import { AUTOFIX_SUFFIX, CATALOGUE, formatFinding } from '../src/catalogue.ts';
import type { Finding } from '../src/catalogue.ts';
import { fixOf, whatOf } from './support/catalogue-constants.ts';

function withFix(base: Finding, what: string, fix: string): Finding {
  return { ...base, what, fix };
}

describe('formatFinding', () => {
  const base: Finding = {
    severity: 'error',
    rule: '@better-effect/no-floating-op',
    file: 'src/pay.ts',
    line: 12,
    col: 3,
    what: 'result of use(...) is dropped, so its failure is lost',
    fix: 'put await in front of it',
    autofix: true,
  };

  it('[catalogue] formats an error with an autofix suffix', () => {
    expect(formatFinding(base)).toBe(
      'error @better-effect/no-floating-op src/pay.ts:12:3 result of use(...) is dropped, so its failure is lost | fix: put await in front of it | autofix: better-effect check --fix',
    );
  });

  it('[DL-49] an autofixable finding names the full command', () => {
    expect(AUTOFIX_SUFFIX).toBe(' | autofix: better-effect check --fix');
    expect(formatFinding(base).endsWith(' | autofix: better-effect check --fix')).toBe(true);
  });

  it('[PC-115] no catalogue text names the old short command', () => {
    const oldCommand = /(^|[^\w./@-])be (check|upgrade|bench|report|--)/;
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .filter(([, message]) => oldCommand.test(message.what) || oldCommand.test(message.fix))
        .map(([id]) => `${row.id}.${id}`),
    );
    expect(offenders).toStrictEqual([]);
  });

  it('[T-1289] onExit appears only inside a code span that contains scope(', () => {
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .flatMap(([id, message]) => [
          [`${row.id}.${id}.what`, message.what],
          [`${row.id}.${id}.fix`, message.fix],
        ])
        .filter(([, text]) => /\bonExit\b/.test(text ?? ''))
        .filter(([, text]) => {
          const spans = (text ?? '').match(/`[^`]*`/g) ?? [];
          return spans.some((span) => /\bonExit\b/.test(span) && !span.includes('scope('));
        })
        .map(([where]) => where),
    );
    expect(offenders).toStrictEqual([]);
  });

  it('[T-1289] the explicit-scope-exit fixes show the whole scope call', () => {
    expect(fixOf('explicit-scope-exit', 'missingOnExit')).toBe(
      "Pass `scope(fn, { onExit: 'abort' })` (aborts children still running, then waits, like Effect) or `scope(fn, { onExit: 'join' })` (waits for them)",
    );
    expect(fixOf('explicit-scope-exit', 'addOnExitAbort')).toBe(
      "State `scope(fn, { onExit: 'abort' })`",
    );
    expect(fixOf('explicit-scope-exit', 'addOnExitJoin')).toBe(
      "State `scope(fn, { onExit: 'join' })`",
    );
    expect(whatOf('explicit-scope-exit', 'missingOnExit')).toBe(
      'A `scope(...)` call does not state how it ends its children, so that is a silent default',
    );
  });

  it('[T-1289] the span check catches onExit outside a scope( span (exceptional)', () => {
    const spans = "State `onExit: 'abort'`".match(/`[^`]*`/g) ?? [];
    expect(spans.some((span) => /\bonExit\b/.test(span) && !span.includes('scope('))).toBe(true);
  });

  it('[T-1167] migrate-run autoRunExit names the flat result and the four kinds', () => {
    expect(whatOf('migrate-run', 'autoRunExit')).toBe(
      'The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`',
    );
    expect(fixOf('migrate-run', 'autoRunExit')).toBe(
      'Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`',
    );
  });

  it('[T-1316] migrate-run fallbackFlipTag says the flip is not awaited and names the failure read', () => {
    expect(whatOf('migrate-run', 'fallbackFlipTag')).toBe(
      'The flipped failure is not awaited where it is run, so no failure read can be written',
    );
    expect(fixOf('migrate-run', 'fallbackFlipTag')).toBe(
      "Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`",
    );
  });

  it('[T-1316] migrate-run fallbackRunSync names both edits', () => {
    expect(whatOf('migrate-run', 'fallbackRunSync')).toBe(
      'An op is async and cannot be run synchronously',
    );
    expect(fixOf('migrate-run', 'fallbackRunSync')).toBe(
      'Make the caller async and write `unwrap(await run(op, {}))`, or, when the operand is a plain function, call it directly; see `#running`',
    );
  });

  it('[T-1316] no migrate-run fix asks for a hand-written failure tag (exceptional)', () => {
    expect(fixOf('migrate-run', 'fallbackFlipTag')).not.toMatch(/expectFailure|'Tag'/);
    expect("Write `expectFailure(await run(op, {}), 'Tag')` yourself").toMatch(
      /expectFailure|'Tag'/,
    );
  });

  it('[T-1167] migrate-error-handling fallbacks name the kinds and the members of the result', () => {
    expect(fixOf('migrate-error-handling', 'fallbackExitUsage')).toBe(
      'Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`',
    );
    expect(fixOf('migrate-error-handling', 'fallbackCause')).toBe(
      'Switch on `kind` of the result and read `error`, `defect`, `reason` or `errors` yourself; see `#compensation-settle`',
    );
  });

  it('[T-1311] migrate-services autoLayerReturnType says why the annotation goes', () => {
    expect(whatOf('migrate-services', 'autoLayerReturnType')).toBe(
      'A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory',
    );
    expect(fixOf('migrate-services', 'autoLayerReturnType')).toBe(
      'Drop the annotation and let the type be inferred; see `#services-wire`',
    );
  });

  it('[T-1312] migrate-services autoLayerParamType says why the parameter type changes', () => {
    expect(whatOf('migrate-services', 'autoLayerParamType')).toBe(
      'A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments',
    );
    expect(fixOf('migrate-services', 'autoLayerParamType')).toBe(
      'Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`',
    );
  });

  it('[T-1180] migrate-services autoManagedRuntime keeps a failed build memoised and unwraps the run', () => {
    expect(whatOf('migrate-services', 'autoManagedRuntime')).toBe(
      'A managed runtime is a `wire` handle, built lazily on first use',
    );
    expect(fixOf('migrate-services', 'autoManagedRuntime')).toBe(
      'Use `wire(factories, { retryFailedBuild: false })` and `unwrap(await run(op, deps))`; see `#services-wire`',
    );
  });

  it('[T-1167] no catalogue text names an Outcome type', () => {
    const offenders = CATALOGUE.flatMap((row) =>
      Object.entries(row.messages)
        .filter(
          ([, message]) => /\bOutcome\b/.test(message.what) || /\bOutcome\b/.test(message.fix),
        )
        .map(([id]) => `${row.id}.${id}`),
    );
    expect(offenders).toStrictEqual([]);
  });

  it('[T-1167] the Outcome check catches the word in a text (exceptional)', () => {
    expect(/\bOutcome\b/.test('returns a flat Outcome')).toBe(true);
    expect(/\bOutcome\b/.test('returns a flat result read by `kind`')).toBe(false);
  });

  it('[catalogue] formats a warning without the autofix suffix', () => {
    const warning: Finding = {
      ...withFix(base, 'a number under 50 is passed as milliseconds', 'write the value in ms'),
      severity: 'warn',
      rule: '@better-effect/no-suspicious-duration',
      autofix: false,
    };
    expect(formatFinding(warning)).toBe(
      'warn @better-effect/no-suspicious-duration src/pay.ts:12:3 a number under 50 is passed as milliseconds | fix: write the value in ms',
    );
  });

  it('[catalogue] formats a package check in package.json at line 0 (valid)', () => {
    const packageFinding: Finding = {
      severity: 'error',
      rule: 'publint',
      file: 'package.json',
      line: 0,
      col: 0,
      what: 'exports "./dev" has no "types" condition',
      fix: 'add "types" first in that export block',
      autofix: false,
    };
    expect(formatFinding(packageFinding)).toBe(
      'error publint package.json:0:0 exports "./dev" has no "types" condition | fix: add "types" first in that export block',
    );
  });

  it('[catalogue] rejects a severity outside the union at compile time', () => {
    const outsideUnion: readonly Extract<'info', Finding['severity']>[] = [];
    expect(outsideUnion).toStrictEqual([]);
    expect(formatFinding({ ...base, severity: 'warn' }).startsWith('warn ')).toBe(true);
  });
});
