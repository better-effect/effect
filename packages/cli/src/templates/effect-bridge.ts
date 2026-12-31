import type { BridgeMajor } from '../bridge.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';

export interface OldApiNames {
  readonly callback: string;
  readonly succeed: string;
  readonly fail: string;
  readonly die: string;
  readonly interrupt: string;
  readonly runPromiseExit: string;
  readonly exitReader: string;
  readonly failReader: string;
  readonly dieReader: string;
  readonly interruptReader: string;
}

export const OLD_API: Readonly<Record<BridgeMajor, OldApiNames>> = Object.freeze({
  3: Object.freeze({
    callback: 'async',
    succeed: 'succeed',
    fail: 'fail',
    die: 'die',
    interrupt: 'interrupt',
    runPromiseExit: 'runPromiseExit',
    exitReader: 'isSuccess',
    failReader: 'failures',
    dieReader: 'defects',
    interruptReader: 'isInterrupted',
  }),
  4: Object.freeze({
    callback: 'callback',
    succeed: 'succeed',
    fail: 'fail',
    die: 'die',
    interrupt: 'interrupt',
    runPromiseExit: 'runPromiseExit',
    exitReader: 'match',
    failReader: 'isFailReason',
    dieReader: 'isDieReason',
    interruptReader: 'isInterruptReason',
  }),
});

const READER_LINES: Readonly<Record<BridgeMajor, (names: OldApiNames) => readonly string[]>> =
  Object.freeze({
    3: (names) => [
      'const readExit = (exit: ExitOf): ExitView =>',
      `  Exit.${names.exitReader}(exit) ? { value: exit.value } : { cause: exit.cause };`,
      'const failuresOf = (cause: CauseOf): readonly unknown[] =>',
      `  Array.from(Cause.${names.failReader}(cause));`,
      'const defectsOf = (cause: CauseOf): readonly unknown[] =>',
      `  Array.from(Cause.${names.dieReader}(cause));`,
      'const interruptedOf = (cause: CauseOf): boolean =>',
      `  Cause.${names.interruptReader}(cause);`,
    ],
    4: (names) => [
      'const readExit = (exit: ExitOf): ExitView =>',
      `  Exit.${names.exitReader}(exit, {`,
      '    onSuccess: (value): ExitView => ({ value }),',
      '    onFailure: (cause): ExitView => ({ cause }),',
      '  });',
      'const failuresOf = (cause: CauseOf): readonly unknown[] =>',
      `  cause.reasons.filter(Cause.${names.failReader}).map(({ error }) => error);`,
      'const defectsOf = (cause: CauseOf): readonly unknown[] =>',
      `  cause.reasons.filter(Cause.${names.dieReader}).map(({ defect }) => defect);`,
      'const interruptedOf = (cause: CauseOf): boolean =>',
      `  cause.reasons.some(Cause.${names.interruptReader});`,
    ],
  });

const DEPRECATED =
  '@deprecated kept for Effect behaviour; remove when no longer needed (compat: effect-bridge)';

const HEADER: readonly string[] = Object.freeze([
  '// This file is user code. `better-effect upgrade` wrote it once and will not touch it again:',
  '// edit it freely, and delete it when the last file that needs it is migrated.',
  '//',
  '// It converts in both directions between old-library effects and better-effect ops.',
  '// Three limits come with the conversion:',
  '// 1. Per-fiber state does not cross. Fiber references and the context of the old runtime stay',
  '//    on the side that set them.',
  '// 2. The side that opened a resource closes it. A scope or finalizer that an effect opened is',
  '//    closed by that effect, and the op that wraps it never receives the resource.',
  '// 3. The span context passes through only when both sides share one OpenTelemetry set-up.',
  '//',
  '// Types are loose at this border on purpose: narrow a value where you call the bridge.',
]);

const SHARED_TYPES: readonly string[] = Object.freeze([
  'type EffectOf = Parameters<typeof runPromiseExit>[0];',
  'type ExitOf = Awaited<ReturnType<typeof runPromiseExit>>;',
  "type CauseOf = Extract<ExitOf, { readonly cause: unknown }>['cause'];",
  'type ExitView =',
  '  | { readonly cause?: undefined; readonly value: unknown }',
  '  | { readonly cause: CauseOf; readonly value?: undefined };',
]);

const SHARED_BODY: readonly string[] = Object.freeze([
  'interface OpFromEffectOptions<E> {',
  '  readonly errors: readonly (new (...args: never[]) => E)[];',
  '}',
  '',
  'const errorsField = (errors: readonly unknown[]) => (errors.length === 0 ? {} : { errors });',
  '',
  'function effectOfResult<A, E>(result: Result<A, E>) {',
  '  switch (result.kind) {',
  "    case 'ok':",
  '      return succeed(result.value);',
  "    case 'failure':",
  '      return fail(result.error);',
  "    case 'defect':",
  '      return die(result.defect);',
  "    case 'aborted':",
  '      return interrupt();',
  '  }',
  '}',
  '',
  'function resultOfCause<E>(',
  '  cause: CauseOf,',
  '  options: OpFromEffectOptions<E>,',
  '  signal: AbortSignal | undefined,',
  '): Result<never, E> {',
  '  const classes = [...options.errors];',
  '  const listed = (error: unknown): error is E => classes.some((type) => error instanceof type);',
  '  const defects = [...defectsOf(cause)];',
  '  const typed: E[] = [];',
  '  for (const error of failuresOf(cause)) {',
  '    if (listed(error)) typed.push(error);',
  '    else defects.push(error);',
  '  }',
  '  const reason = signal?.reason;',
  '  const abort = interruptedOf(cause) ? [reason] : [];',
  '  const [firstDefect, ...otherDefects] = defects;',
  '  if (defects.length > 0) {',
  "    return { kind: 'defect', defect: firstDefect, ...errorsField([...otherDefects, ...typed, ...abort]) };",
  '  }',
  '  const [firstFailure, ...otherFailures] = typed;',
  '  if (firstFailure !== undefined) {',
  '    return { ...err(firstFailure), ...errorsField([...otherFailures, ...abort]) };',
  '  }',
  "  return { kind: 'aborted', reason };",
  '}',
  '',
  '/**',
  ' * Wraps an op as an old-library effect. The caller waits for the op to finish after it',
  ' * interrupts the effect.',
  ' *',
  ` * ${DEPRECATED}`,
  ' */',
  'export function effectFromOp<A, E, R>(target: Op<A, E, R>, deps: R) {',
  '  return callback((resume: (effect: ReturnType<typeof effectOfResult<A, E>>) => void, signal) => {',
  '    const settled = run(target, deps, { signal }).then((result) => {',
  '      resume(effectOfResult(result));',
  '    });',
  '    return callback((finish) => {',
  '      void settled.then(() => {',
  '        finish(succeed(undefined));',
  '      });',
  '    });',
  '  });',
  '}',
  '',
  '/**',
  ' * Wraps an old-library effect as an op. A failure that is an instance of a class in `errors`',
  ' * is a typed failure. Every other failure, and every defect, is a defect. When a cause holds',
  ' * several outcomes, the first defect wins, then the first typed failure, then the interruption,',
  ' * and the rest stay in the `errors` list of the result.',
  ' *',
  ` * ${DEPRECATED}`,
  ' */',
  'export function opFromEffect<E = never>(',
  '  effect: EffectOf,',
  '  options: OpFromEffectOptions<E>,',
  '): Op<unknown, E> {',
  '  return async (_deps, ctx) => {',
  '    const signal = ctx?.signal;',
  '    const exit = await runPromiseExit(effect, signal === undefined ? {} : { signal });',
  '    const view = readExit(exit);',
  '    return view.cause === undefined ? ok(view.value) : resultOfCause(view.cause, options, signal);',
  '  };',
  '}',
]);

export function bridgeText(
  major: BridgeMajor,
  options: { readonly importStyle: ImportStyle; readonly extension: ImportExtension },
): string {
  const names = OLD_API[major];
  return [
    ...HEADER,
    '',
    "import { Cause, Effect, Exit } from 'effect';",
    ...importLines(options.importStyle, [
      { from: 'core', values: ['err', 'ok', 'run', 'type Op', 'type Result'] },
    ]),
    '',
    `const callback = Effect.${names.callback};`,
    `const succeed = Effect.${names.succeed};`,
    `const fail = Effect.${names.fail};`,
    `const die = Effect.${names.die};`,
    `const interrupt = Effect.${names.interrupt};`,
    `const runPromiseExit = Effect.${names.runPromiseExit};`,
    '',
    ...SHARED_TYPES,
    '',
    ...READER_LINES[major](names),
    '',
    ...SHARED_BODY,
    '',
  ].join('\n');
}
