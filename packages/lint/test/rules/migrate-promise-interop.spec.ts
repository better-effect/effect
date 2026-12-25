import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop] already an airlock call',
    code: withHeader('airlock({ classify: toErr })((s) => f(s));'),
  },
  {
    name: '[migrate-promise-interop] an unrelated object with a tryPromise method',
    code: withHeader('client.tryPromise({ try: a, catch: b });'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-promise-interop] object form with a signal',
    code: withHeader(
      'Effect.tryPromise({ try: (signal) => sdk.send(cmd, { abortSignal: signal }), catch: (cause) => new AwsCallFailed({ cause }) });',
    ),
    errors: [reportAt('autoAirlock', 2, 1)],
    output: withHeader(
      'airlock({ classify: (cause) => new AwsCallFailed({ cause }), retryOnError: false })((signal) => sdk.send(cmd, { abortSignal: signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop] no signal in the old try means no signal parameter',
    code: withHeader('Effect.tryPromise({ try: () => get(), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader('airlock({ classify: toErr, retryOnError: false })(() => get());'),
  },
  {
    name: '[migrate-promise-interop] try and catch given as method shorthand',
    code: withHeader(
      'Effect.tryPromise({ try(signal) { return f(signal); }, catch(e) { return new E({ e }); } });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: function (e) { return new E({ e }); }, retryOnError: false })(function (signal) { return f(signal); });',
    ),
  },
  {
    name: '[migrate-promise-interop] properties given in the opposite order',
    code: withHeader('Effect.tryPromise({ catch: (e) => new E({ e }), try: () => f() });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: (e) => new E({ e }), retryOnError: false })(() => f());',
    ),
  },
  {
    name: '[migrate-promise-interop] generic type arguments are dropped',
    code: withHeader(
      'Effect.tryPromise<Res, Failed>({ try: () => get(), catch: () => new Failed() });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: () => new Failed(), retryOnError: false })(() => get());',
    ),
  },
  {
    name: '[migrate-promise-interop] function form without catch widens to UnknownFailure',
    code: withHeader('const call = Effect.tryPromise(() => fetch(url));'),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'fetch' })],
    output: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const call = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch(url));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.try function form widens to UnknownFailure too, and an existing import is reused',
    code: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const parsed = Effect.try(() => JSON.parse(text));',
      ),
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const parsed = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => JSON.parse(text));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.promise keeps a rejection a defect',
    code: withHeader('Effect.promise(() => send(r));'),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'send' })],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => send(r));',
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.try with a block body keeps the block verbatim',
    code: withHeader(
      lines(
        'Effect.try({',
        '  try: () => {',
        "    const out = execFileSync('aws', args);",
        '    return String(out);',
        '  },',
        '  catch: (cause) => new OperatorCallFailed({ cause }),',
        '});',
      ),
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => new OperatorCallFailed({ cause }), retryOnError: false })(() => {',
        "    const out = execFileSync('aws', args);",
        '    return String(out);',
        '  });',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback with succeed-only resumes forwards the signal to the request',
    code: withHeader(
      lines(
        'Effect.callback<Out>((resume, signal) => {',
        '  const req = http.request(url, { signal }, (res) => {',
        '    resume(Effect.succeed(read(res)));',
        '  });',
        '  req.end();',
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<Out>((resolve) => {',
        '  const req = http.request(url, { signal }, (res) => {',
        '    resolve(read(res));',
        '  });',
        '  req.end();',
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] a transport error that the router models as a success value',
    code: withHeader(
      lines(
        'Effect.callback<SendOutcome>((resume) => {',
        '  const failed = (e: unknown) => resume(Effect.succeed({ status: 0, error: code(e) }));',
        "  out.on('error', failed);",
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<SendOutcome>((resolve) => {',
        '  const failed = (e: unknown) => resolve({ status: 0, error: code(e) });',
        "  out.on('error', failed);",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback with fail resumes of tagged classes',
    code: withHeader(
      lines(
        'Effect.callback<string, Closed | Refused>((resume) => {',
        "  sock.on('close', () => resume(Effect.fail(new Closed())));",
        "  sock.on('refused', () => resume(Effect.fail(new Refused())));",
        "  sock.on('data', (d) => resume(Effect.succeed(String(d))));",
        '});',
      ),
    ),
    errors: [report('autoCallbackFailure')],
    output: withHeader(
      lines(
        "airlock({ classify: (cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && (cause.name === 'Closed' || cause.name === 'Refused')) return cause as Closed | Refused; throw cause; }, retryOnError: false })(() => new Promise<string>((resolve, reject) => {",
        "  sock.on('close', () => reject(new Closed()));",
        "  sock.on('refused', () => reject(new Refused()));",
        "  sock.on('data', (d) => resolve(String(d)));",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] resume with die rejects with the original value, which classify rethrows',
    code: withHeader(
      lines(
        'Effect.callback<number>((resume) => {',
        "  job.on('crash', (d) => resume(Effect.die(d)));",
        "  job.on('done', (n) => resume(Effect.succeed(n)));",
        '});',
      ),
    ),
    errors: [report('autoCallbackDefect')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<number>((resolve, reject) => {',
        "  job.on('crash', (d) => reject(d));",
        "  job.on('done', (n) => resolve(n));",
        '}));',
      ),
    ),
  },
  {
    name: '[MPL-02] a callback that dies first and fails with a class later gets the failure id once',
    code: withHeader(
      lines(
        'Effect.callback<number, Closed>((resume) => {',
        "  job.on('crash', (d) => resume(Effect.die(d)));",
        "  sock.on('close', () => resume(Effect.fail(new Closed())));",
        '});',
      ),
    ),
    errors: [report('autoCallbackFailure')],
    output: withHeader(
      lines(
        "airlock({ classify: (cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && cause.name === 'Closed') return cause as Closed; throw cause; }, retryOnError: false })(() => new Promise<number>((resolve, reject) => {",
        "  job.on('crash', (d) => reject(d));",
        "  sock.on('close', () => reject(new Closed()));",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback returning a sync finalizer becomes an abort listener',
    code: withHeader(
      lines(
        'Effect.callback<void>((resume, signal) => {',
        '  const t = setTimeout(() => resume(Effect.succeed(undefined)), ms);',
        '  return Effect.sync(() => clearTimeout(t));',
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<void>((resolve) => {',
        '  const t = setTimeout(() => resolve(undefined), ms);',
        "  signal.addEventListener('abort', () => clearTimeout(t), { once: true });",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] a call that is the operand of yield star inside a generator',
    code: withHeader(
      'Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => f(), catch: toErr }); });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'Effect.gen(function* () { return yield* airlock({ classify: toErr, retryOnError: false })(() => f()); });',
    ),
  },
  {
    name: '[migrate-promise-interop] resume with an arbitrary effect',
    code: withHeader('Effect.callback((resume) => { cb(() => resume(next)); });'),
    errors: [report('fallbackResumeEffect')],
    output: null,
  },
  {
    name: '[migrate-promise-interop] callback returning a finalizer that is not Effect.sync',
    code: withHeader('Effect.callback((resume) => { start(resume); return cleanupEffect; });'),
    errors: [report('fallbackFinalizer')],
    output: null,
  },
  {
    name: '[migrate-promise-interop] a catch mapping that returns an Effect',
    code: withHeader(
      'Effect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });',
    ),
    errors: [report('fallbackCatchEffect')],
    output: null,
  },
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
