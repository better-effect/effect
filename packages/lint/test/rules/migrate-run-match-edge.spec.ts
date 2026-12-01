/*
# Feature: migrate-run turns `Effect.match` at the run edge into a branch on the result kind (T-1596)

`Effect.runPromise(Effect.match(op, { onSuccess, onFailure }))` folds the failure into a value inside Effect, then runs. In better-effect the run returns a result with four kinds, so the same edge reads `result.kind`: `ok` goes to `onSuccess`, `failure` to `onFailure`, and `defect` and `aborted` propagate exactly as `unwrap` does (the value thrown is `result.defect` / `result.reason`). The branch is written with `switch` and `satisfies never` (D-29) once, at the app's own edge helper (DL-97): the rewrite applies only where the run is the final `return` of an async function, which is that helper. The report stays `autoRun`.

Scenario: the worker edge helper becomes a run plus one switch on kind
  Given an async function whose last statement in a `try` is `return await Effect.runPromise(Effect.match(program, { onFailure: (error) => toErrorResponse(error, headers), onSuccess: (response) => (headers ? withHeaders(response, headers) : response) }))`
  When the rule runs with --fix
  Then the statement becomes `const result = await run(program, {});` followed by `switch (result.kind)` with `case 'ok'` (binds the handler parameter to `result.value`, returns the handler body), `case 'failure'` (binds the parameter to `result.error`, returns the body), `case 'defect': throw result.defect;`, `case 'aborted': throw result.reason;` and `default: return result satisfies never;`
  And the parentheses around an arrow body are dropped, the rest of the file is byte-identical

Scenario: handlers given by reference are called with the value or the error
  Given `return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }))` in an async function, in either property order
  When the rule runs with --fix
  Then `case 'ok'` returns `render(result.value)` and `case 'failure'` returns `renderError(result.error)`, and the operand is run as `run(load(id), {})`

Scenario: the result name does not clash (exceptional)
  Given the same site in a function that already has a binding called `result`
  Then the result is called `result2`

Scenario: any other shape is reported and left unchanged (invalid)
  Given the match run is assigned (`const r = await Effect.runPromise(Effect.match(...))`), or sits in a function that is not async, or a handler is an arrow with a block body, or a handler has no single plain identifier parameter, or the second argument is not an object literal with exactly `onSuccess` and `onFailure`
  When the rule runs with --fix
  Then it reports `autoRun` and changes nothing (no `unwrap(await run(Effect.match(...)))` that mixes the two worlds)

Scenario: the output is stable (idempotent)
  Given the rewritten output of the first scenario
  Then the rule reports nothing on it

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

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
  '        throw result.defect;',
  "      case 'aborted':",
  '        throw result.reason;',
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
  '      throw result.defect;',
  "    case 'aborted':",
  '      throw result.reason;',
  '    default:',
  '      return result satisfies never;',
  '  }',
);

/** A match run that is reported by `autoRun` and left unchanged. */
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
        '      throw result2.defect;',
        "    case 'aborted':",
        '      throw result2.reason;',
        '    default:',
        '      return result2 satisfies never;',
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
