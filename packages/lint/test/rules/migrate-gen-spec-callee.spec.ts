import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { op } from '@better-effect/core';",
  "import { BadRequestError, ExternalServiceError } from './errors';",
  "import { decodeFeedbackRequest } from './validation';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const derived = (name: string): string =>
  `<{ errors: ErrorOf<${q(name)}>; deps: Deps<${q(name)}> }>`;

/** A handler generator that reads `callee(body)` and returns the result. */
const handler = (callee: string): string[] => [
  'export const handleFeedbackPost = Effect.gen(function* () {',
  `  const feedback = yield* ${callee}(body);`,
  '  return feedback;',
  '});',
];
/** The same handler rewritten to an op with the given spec text. */
const migrated = (callee: string, spec: string): string[] => [
  `export const handleFeedbackPost = op${spec}('handleFeedbackPost')(async ({ use }) => {`,
  `  const feedback = await use(${callee}(body));`,
  '  return feedback;',
  '});',
];

const OP_CALLEE =
  "const decodeNote = op<{ errors: BadRequestError }>('decodeNote')(async () => 1);";
const PLAIN_CALLEE = (type: string): string =>
  `const decodeFeedback = (payload: unknown): ${type} => Effect.fail(new BadRequestError());`;

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] a same-file op callee keeps the ReturnType entries (pinned)',
    filename: 'src/sample.ts',
    code: lines(HEADER, OP_CALLEE, ...handler('decodeNote')),
    errors: [report('autoGen')],
    output: lines(HEADER, OP_CALLEE, ...migrated('decodeNote', derived('decodeNote'))),
  },
  {
    name: '[migrate-gen] an imported callee listed in opImports keeps the ReturnType entries',
    filename: 'src/sample.ts',
    options: [{ opImports: ['decodeFeedbackRequest'] }],
    code: lines(HEADER, ...handler('decodeFeedbackRequest')),
    errors: [report('autoGen')],
    output: lines(HEADER, ...migrated('decodeFeedbackRequest', derived('decodeFeedbackRequest'))),
  },
  {
    name: '[migrate-gen] an imported callee with no opImports option keeps the entries (pinned)',
    filename: 'src/sample.ts',
    code: lines(HEADER, ...handler('decodeFeedbackRequest')),
    errors: [report('autoGen')],
    output: lines(HEADER, ...migrated('decodeFeedbackRequest', derived('decodeFeedbackRequest'))),
  },
  {
    name: '[migrate-gen] a plain callee with a declared error type states the union, no deps',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      PLAIN_CALLEE('Effect.Effect<Feedback, BadRequestError | ExternalServiceError>'),
      'export const handleFeedbackPost = Effect.gen(function* () {',
      '  const feedback = yield* decodeFeedback(body);',
      '  if (feedback.blocked) yield* new ExternalServiceError();',
      '  return feedback;',
      '});',
    ),
    errors: [report('autoEffectType'), report('autoGen')],
    output: lines(
      HEADER,
      PLAIN_CALLEE('Op<Feedback, BadRequestError | ExternalServiceError>'),
      "export const handleFeedbackPost = op<{ errors: ExternalServiceError | BadRequestError }>('handleFeedbackPost')(async ({ use, fail }) => {",
      '  const feedback = await use(decodeFeedback(body));',
      '  if (feedback.blocked) return fail(new ExternalServiceError());',
      '  return feedback;',
      '});',
    ),
  },
  {
    name: '[migrate-gen] an imported callee missing from a given opImports waits',
    filename: 'src/sample.ts',
    options: [{ opImports: [] }],
    code: lines(HEADER, ...handler('decodeFeedbackRequest')),
    errors: [report('pendingCalleeSpec')],
    output: null,
  },
  {
    name: '[migrate-gen] an unannotated same-file plain callee waits',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const decodeFeedback = (payload: unknown) => Effect.succeed(payload);',
      ...handler('decodeFeedback'),
    ),
    errors: [report('pendingCalleeSpec')],
    output: null,
  },
  {
    name: '[migrate-gen] a plain callee that declares dependencies waits',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      PLAIN_CALLEE('Effect.Effect<Feedback, BadRequestError, Clock>'),
      ...handler('decodeFeedback'),
    ),
    errors: [report('autoEffectType'), report('pendingCalleeSpec')],
    output: lines(
      HEADER,
      PLAIN_CALLEE('Op<Feedback, BadRequestError, Clock>'),
      ...handler('decodeFeedback'),
    ),
    followUp: true,
  },
  {
    name: '[migrate-gen] a parameter of the enclosing function used as the callee waits',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'export const make = (decode) =>',
      '  Effect.gen(function* () {',
      '    return yield* decode(body);',
      '  });',
    ),
    errors: [report('pendingCalleeSpec')],
    output: null,
  },
];

runRuleCases(
  'migrate-gen-spec-callee',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
