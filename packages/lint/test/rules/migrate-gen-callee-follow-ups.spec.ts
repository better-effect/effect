import { describe, expect, it } from '@rstest/core';
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report, reportWithSuggestions } from '../support/cases.ts';
import { rowOf } from '../../src/catalogue.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { op } from '@better-effect/core';",
  "import { BadRequestError, ExternalServiceError } from './errors';",
);
const DECODE_IMPORT = "import { decode } from './validation';";
const ALIASED_IMPORT = "import { decode as read } from './validation';";
const READERS_IMPORT = "import { readBody, readNote } from './validation';";

const q = (name: string): string => `ReturnType<typeof ${name}>`;
const derived = (name: string): string =>
  `<{ errors: ErrorOf<${q(name)}>; deps: Deps<${q(name)}> }>`;
const waits = (...callees: string[]) =>
  report('pendingCalleeSpec', { callees: callees.map((callee) => `\`${callee}\``).join(', ') });

const handler = (callee: string): string[] => [
  'export const handleFeedbackPost = Effect.gen(function* () {',
  `  const feedback = yield* ${callee}(body);`,
  '  return feedback;',
  '});',
];
const migrated = (callee: string, spec: string): string[] => [
  `export const handleFeedbackPost = op${spec}('handleFeedbackPost')(async ({ use }) => {`,
  `  const feedback = await use(${callee}(body));`,
  '  return feedback;',
  '});',
];

const declaredCallee = (type: string): string =>
  `const decodeFeedback = (payload: unknown): ${type} => load(payload);`;

const waitingImport = (
  id: string,
  title: string,
  importLine: string,
  opImports: readonly string[],
  callee: string,
): InvalidCase => ({
  name: `${id} [regression] ${title}`,
  filename: 'src/sample.ts',
  options: [{ opImports: [...opImports] }],
  code: lines(HEADER, importLine, ...handler(callee)),
  errors: [waits(callee)],
  output: null,
});

const derivedImport = (
  id: string,
  title: string,
  importLine: string,
  opImports: readonly string[],
  callee: string,
): InvalidCase => ({
  name: `${id} [regression] ${title}`,
  filename: 'src/sample.ts',
  options: [{ opImports: [...opImports] }],
  code: lines(HEADER, importLine, ...handler(callee)),
  errors: [report('autoGen')],
  output: lines(HEADER, importLine, ...migrated(callee, derived(callee))),
});

const declaredErrors = (
  id: string,
  title: string,
  declaredType: string,
  opType: string,
  spec: string,
): InvalidCase => ({
  name: `${id} [regression] ${title}`,
  filename: 'src/sample.ts',
  code: lines(HEADER, declaredCallee(declaredType), ...handler('decodeFeedback')),
  errors: [report('autoEffectType'), report('autoGen')],
  output: lines(HEADER, declaredCallee(opType), ...migrated('decodeFeedback', spec)),
});

const invalid: InvalidCase[] = [
  waitingImport(
    '[PCS-02]',
    'an import that is missing from opImports waits and is named',
    DECODE_IMPORT,
    [],
    'decode',
  ),
  {
    name: '[PCS-03] [regression] two calls of one callee give one report that names it once',
    filename: 'src/sample.ts',
    options: [{ opImports: [] }],
    code: lines(
      HEADER,
      DECODE_IMPORT,
      'export const handleFeedbackPost = Effect.gen(function* () {',
      '  const first = yield* decode(body);',
      '  const second = yield* decode(body);',
      '  return [first, second];',
      '});',
    ),
    errors: [waits('decode')],
    output: null,
  },
  {
    name: '[PCS-04] [regression] two waiting callees give one report with both names in call order',
    filename: 'src/sample.ts',
    options: [{ opImports: [] }],
    code: lines(
      HEADER,
      READERS_IMPORT,
      'export const handleFeedbackPost = Effect.gen(function* () {',
      '  const note = yield* readNote(request);',
      '  return yield* readBody(note);',
      '});',
    ),
    errors: [waits('readNote', 'readBody')],
    output: null,
  },
  {
    name: '[PCS-05] [regression] two generators that wait on one callee give two reports',
    filename: 'src/sample.ts',
    options: [{ opImports: [] }],
    code: lines(
      HEADER,
      DECODE_IMPORT,
      ...handler('decode'),
      'export const handleNotePost = Effect.gen(function* () {',
      '  return yield* decode(body);',
      '});',
    ),
    errors: [waits('decode'), waits('decode')],
    output: null,
  },
  {
    name: '[PCS-06] [regression] a callee annotated as an op gives the derived spec',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      declaredCallee('Op<Feedback, BadRequestError, Clock>'),
      ...handler('decodeFeedback'),
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      declaredCallee('Op<Feedback, BadRequestError, Clock>'),
      ...migrated('decodeFeedback', derived('decodeFeedback')),
    ),
  },
  {
    name: '[PCS-07] [regression] an annotated parameter as the callee gives the derived spec',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'export const make = (decode: Decode) =>',
      '  Effect.gen(function* () {',
      '    return yield* decode(body);',
      '  });',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      'export const make = (decode: Decode) =>',
      `  op${derived('decode')}('make')(async ({ use }) => {`,
      '    return await use(decode(body));',
      '  });',
    ),
  },
  {
    name: '[PCS-08] [regression] a generic callee gives the derived spec without its type parameter',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const decodeFeedback = <E,>(payload: E): Effect.Effect<Feedback, E> => load(payload);',
      ...handler('decodeFeedback'),
    ),
    errors: [report('autoEffectType'), report('autoGen')],
    output: lines(
      HEADER,
      'const decodeFeedback = <E,>(payload: E): Op<Feedback, E> => load(payload);',
      ...migrated('decodeFeedback', derived('decodeFeedback')),
    ),
  },
  {
    name: '[PCS-09] [regression] a local of an enclosing function hides a top-level callee',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const decodeFeedback = (payload: unknown) => Effect.succeed(payload);',
      'export function make(load: Load) {',
      '  const decodeFeedback = load();',
      '  return Effect.gen(function* () {',
      '    return yield* decodeFeedback(body);',
      '  });',
      '}',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      'const decodeFeedback = (payload: unknown) => Effect.succeed(payload);',
      'export function make(load: Load) {',
      '  const decodeFeedback = load();',
      `  return op${derived('decodeFeedback')}('sample_L7')(async ({ use }) => {`,
      '    return await use(decodeFeedback(body));',
      '  });',
      '}',
    ),
  },
  declaredErrors(
    '[PCS-10]',
    'a repeated error member of a declared union is stated once',
    'Effect.Effect<Feedback, BadRequestError | BadRequestError>',
    'Op<Feedback, BadRequestError | BadRequestError>',
    '<{ errors: BadRequestError }>',
  ),
  derivedImport(
    '[PCS-11]',
    'an aliased import listed by its local name gives the derived spec',
    ALIASED_IMPORT,
    ['read'],
    'read',
  ),
  waitingImport(
    '[PCS-12]',
    'an aliased import listed by its exported name waits under its local name',
    ALIASED_IMPORT,
    ['decode'],
    'read',
  ),
  derivedImport(
    '[PCS-13]',
    'a package import does not wait',
    "import { decode } from 'validation-package';",
    [],
    'decode',
  ),
  derivedImport(
    '[PCS-14]',
    'a path alias is not read as a relative import, a known gap',
    "import { decode } from '@/decode';",
    [],
    'decode',
  ),
  derivedImport(
    '[PCS-15]',
    'a namespace member as the callee gives the derived spec',
    "import { codec } from './codec';",
    [],
    'codec.decode',
  ),
  declaredErrors(
    '[PCS-16]',
    'a callee that declares never as its error gives an op with no spec',
    'Effect.Effect<Feedback, never>',
    'Op<Feedback, never>',
    '',
  ),
  declaredErrors(
    '[PCS-17]',
    'a callee that declares only its value gives an op with no spec',
    'Effect.Effect<Feedback>',
    'Op<Feedback>',
    '',
  ),
  {
    name: '[PCS-18] [regression] a caller waits one pass while its generator callee is rewritten',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'const decodeFeedback = (payload: unknown) => {',
      '  return Effect.gen(function* () { return payload; });',
      '};',
      ...handler('decodeFeedback'),
    ),
    errors: [report('autoGen'), waits('decodeFeedback')],
    output: lines(
      HEADER,
      'const decodeFeedback = (payload: unknown) => {',
      "  return op('sample_L5')(async () => { return payload; });",
      '};',
      ...handler('decodeFeedback'),
    ),
    followUp: true,
  },
  {
    name: '[PCS-19] [regression] a destructured parameter as the callee waits and is named',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'export const make = ({ decode }) =>',
      '  Effect.gen(function* () {',
      '    return yield* decode(body);',
      '  });',
    ),
    errors: [waits('decode')],
    output: null,
  },
];

const TYPED_HEAD = lines(
  "import { Effect } from 'effect';",
  "class Rejected { readonly kind = 'rejected'; }",
  "class DiscoveryFailed { readonly kind = 'discovery'; }",
  'declare const x: number;',
  'declare const load: (value: number) => never;',
);
const UNION = 'Rejected | DiscoveryFailed';
const verify = (type: string, errors = UNION): string =>
  `const verify = (value: number): ${type}<string, ${errors}> => load(value);`;
const generator = 'Effect.gen(function* () { return yield* verify(x); });';
const inlined = (errors: string): string =>
  `op<{ errors: ${errors} }>('file_L7')(async ({ use }) => { return await use(verify(x)); });`;

const MIXED_HEAD = lines(
  TYPED_HEAD,
  "class RejectedLate { readonly kind = 'late'; }",
  "class Missing { readonly kind = 'missing'; }",
  'declare const read: (value: number) => Effect<string, Missing>;',
);
const MIXED_GENERATOR = 'Effect.gen(function* () { yield* verify(x); return yield* read(x); });';
const mixedOp = (errors: string, deps = ''): string =>
  `op<{ errors: ${errors}${deps} }>('file_L10')(async ({ use }) => { await use(verify(x)); return await use(read(x)); });`;
const besideDerived = (name: string, errors: string): InvalidCase => ({
  name,
  code: lines(MIXED_HEAD, verify('Effect.Effect', errors), MIXED_GENERATOR),
  errors: [
    report('autoEffectType'),
    reportWithSuggestions('autoGen', [
      {
        messageId: 'inlineSpec',
        output: lines(MIXED_HEAD, verify('Effect.Effect', errors), mixedOp(`${errors} | Missing`)),
      },
    ]),
  ],
  output: lines(
    MIXED_HEAD,
    verify('Op', errors),
    mixedOp(`${errors} | ErrorOf<${q('read')}>`, `; deps: Deps<${q('read')}>`),
  ),
});

const typedInvalid: InvalidCase[] = [
  {
    name: '[PCS-20] a declared union that the fix already states gives no inlined spec',
    code: lines(TYPED_HEAD, verify('Effect.Effect'), generator),
    errors: [report('autoEffectType'), report('autoGen')],
    output: lines(TYPED_HEAD, verify('Op'), inlined(UNION)),
  },
  besideDerived('[PCS-21] the inlined spec of a declared union states each member once', UNION),
  besideDerived(
    '[PCS-22] [regression] one declared error beside a derived callee is inlined once',
    'Rejected',
  ),
  besideDerived(
    '[PCS-23] two declared errors with similar names both stay',
    'Rejected | RejectedLate',
  ),
];

describe('pendingCalleeSpec message', () => {
  it('[PCS-01] names the waiting callees and says that one may never become an op', () => {
    const message = rowOf('migrate-gen')?.messages['pendingCalleeSpec'];
    expect(message?.what).toContain('{{callees}}');
    expect(message?.fix).toContain('never becomes an op');
  });
});

runRuleCases(
  'migrate-gen-callee-follow-ups',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'migrate-gen-callee-follow-ups-typed',
  migrateGenRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
