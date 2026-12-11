import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { noNonexhaustiveSwitchRule } from '../../src/rules/no-nonexhaustive-switch.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const FILE = 'src/worker.ts';

const WORKER_BEFORE = lines(
  'const runProgram = async (',
  '  program: Effect.Effect<Response, AppError>,',
  '  headers?: Record<string, string>,',
  '): Promise<Response> => {',
  '  try {',
  '    return await Effect.runPromise(',
  '      Effect.match(program, {',
  '        onFailure: (error) => toErrorResponse(error, headers),',
  '        onSuccess: (response) => (headers ? withHeaders(response, headers) : response),',
  '      }),',
  '    );',
  '  } catch (error) {',
  '    return toErrorResponse(toInternalServerError(error), headers);',
  '  }',
  '};',
);

const WORKER_AFTER = lines(
  'const runProgram = async (',
  '  program: Effect.Effect<Response, AppError>,',
  '  headers?: Record<string, string>,',
  '): Promise<Response> => {',
  '  try {',
  '    const result = await run(program, {});',
  '    switch (result.kind) {',
  "      case 'ok': {",
  '        const response = result.value;',
  '        return headers ? withHeaders(response, headers) : response;',
  '      }',
  "      case 'failure': {",
  '        const error = result.error;',
  '        return toErrorResponse(error, headers);',
  '      }',
  "      case 'defect':",
  "      case 'aborted':",
  '        return panic(causeOf(result));',
  '      default:',
  '        return result satisfies never;',
  '    }',
  '  } catch (error) {',
  '    return toErrorResponse(toInternalServerError(error), headers);',
  '  }',
  '};',
);

const REF_AFTER = lines(
  '  const result = await run(load(id), {});',
  '  switch (result.kind) {',
  "    case 'ok':",
  '      return render(result.value);',
  "    case 'failure':",
  '      return renderError(result.error);',
  "    case 'defect':",
  "    case 'aborted':",
  '      return panic(causeOf(result));',
  '    default:',
  '      return result satisfies never;',
  '  }',
);

const stays = (name: string, code: string): InvalidCase => ({
  name: `[migrate-run][T-1596] ${name}`,
  code: withHeader(code),
  filename: FILE,
  errors: [report('autoRun')],
  output: null,
});

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1596] the rewritten edge helper is stable (idempotent)',
    code: withHeader(WORKER_AFTER),
    filename: FILE,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1596] the worker edge helper becomes a run plus one switch on kind',
    code: withHeader(WORKER_BEFORE),
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(WORKER_AFTER),
  },
  {
    name: '[migrate-run][T-1596] handlers by reference are called with the value or the error',
    code: withHeader(
      lines(
        'export async function handle(id: string) {',
        '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
        '}',
      ),
    ),
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(lines('export async function handle(id: string) {', REF_AFTER, '}')),
  },
  {
    name: '[migrate-run][T-1596] the property order of the handlers does not matter',
    code: withHeader(
      lines(
        'export async function handle(id: string) {',
        '  return await Effect.runPromise(Effect.match(load(id), { onFailure: renderError, onSuccess: render }));',
        '}',
      ),
    ),
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(lines('export async function handle(id: string) {', REF_AFTER, '}')),
  },
  {
    name: '[migrate-run][T-1596] a binding called result in scope gives result2',
    code: withHeader(
      lines(
        'export async function handle(id: string, result: number) {',
        '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
        '}',
      ),
    ),
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'export async function handle(id: string, result: number) {',
        '  const result2 = await run(load(id), {});',
        '  switch (result2.kind) {',
        "    case 'ok':",
        '      return render(result2.value);',
        "    case 'failure':",
        '      return renderError(result2.error);',
        "    case 'defect':",
        "    case 'aborted':",
        '      return panic(causeOf(result2));',
        '    default:',
        '      return result2 satisfies never;',
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1596] a local panic or causeOf in scope gives panicOp and causeOfOp',
    code: withHeader(
      lines(
        'const panic = 1;',
        'const causeOf = 2;',
        'export async function handle(id: string) {',
        '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
        '}',
      ),
    ),
    filename: FILE,
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'const panic = 1;',
        'const causeOf = 2;',
        'export async function handle(id: string) {',
        '  const result = await run(load(id), {});',
        '  switch (result.kind) {',
        "    case 'ok':",
        '      return render(result.value);',
        "    case 'failure':",
        '      return renderError(result.error);',
        "    case 'defect':",
        "    case 'aborted':",
        '      return panicOp(causeOfOp(result));',
        '    default:',
        '      return result satisfies never;',
        '  }',
        '}',
      ),
    ),
  },
  stays(
    'a match run that is assigned is reported and left unchanged',
    lines(
      'export async function handle(id: string) {',
      '  const r = await Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
      '  return r;',
      '}',
    ),
  ),
  stays(
    'a match run in a function that is not async is reported and left unchanged',
    lines(
      'export function handle(id: string) {',
      '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
      '}',
    ),
  ),
  stays(
    'a handler with a block body is reported and left unchanged',
    lines(
      'export async function handle(id: string) {',
      '  return Effect.runPromise(',
      '    Effect.match(load(id), {',
      '      onSuccess: render,',
      '      onFailure: (e) => {',
      '        log(e);',
      '        return fallback;',
      '      },',
      '    }),',
      '  );',
      '}',
    ),
  ),
  stays(
    'a handler without one plain parameter is reported and left unchanged',
    lines(
      'export async function handle(id: string) {',
      '  return Effect.runPromise(',
      '    Effect.match(load(id), { onSuccess: render, onFailure: ({ message }) => message }),',
      '  );',
      '}',
    ),
  ),
  stays(
    'handlers that are not an object literal with onSuccess and onFailure are reported and left unchanged',
    lines(
      'export async function handle(id: string) {',
      '  return Effect.runPromise(Effect.match(load(id), handlers));',
      '}',
    ),
  ),
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

const migratedStaysClean: ValidCase[] = [
  {
    name: '[migrate-run][T-1596] the migrated worker edge helper passes no-nonexhaustive-switch',
    code: withHeader(WORKER_AFTER),
    filename: FILE,
  },
  {
    name: '[migrate-run][T-1596] the migrated handler by reference passes no-nonexhaustive-switch',
    code: withHeader(lines('export async function handle(id: string) {', REF_AFTER, '}')),
    filename: FILE,
  },
];

runRuleCases(
  'no-nonexhaustive-switch',
  noNonexhaustiveSwitchRule,
  { valid: migratedStaysClean, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
