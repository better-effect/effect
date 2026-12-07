import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const note = (name: string) => report('noteSignal', { name });

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop][T-1598] [regression] the airlock with the signal passed is stable (idempotent)',
    code: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(({ signal }) => fetch(url, { signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop][AS-15] a first parameter that is a pattern leaves the try property unmigrated (exceptional)',
    code: withHeader(
      'Effect.tryPromise({ try: ({ signal }) => fetch(url, { signal }), catch: toErr });',
    ),
  },
  {
    name: '[migrate-promise-interop][AS-15] a callback whose signal parameter is a pattern stays unmigrated (exceptional)',
    code: withHeader(
      'Effect.callback<void>((resume, { signal }) => { resume(Effect.succeed(undefined)); });',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-promise-interop][T-1598] fetch with options keeps the old call and gets a note',
    code: withHeader(
      "Effect.tryPromise({ try: () => fetch(url, { method: 'POST', body }), catch: toErr });",
    ),
    errors: [report('autoAirlock'), note('fetch')],
    output: withHeader(
      "airlock({ classify: toErr, retryOnError: false })(() => fetch(url, { method: 'POST', body }));",
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] fetch without options keeps the old call and gets a note',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url), catch: toErr });'),
    errors: [report('autoAirlock'), note('fetch')],
    output: withHeader('airlock({ classify: toErr, retryOnError: false })(() => fetch(url));'),
  },
  {
    name: '[migrate-promise-interop][T-1598] an async block body reports one note per call without a signal',
    code: withHeader(
      lines(
        'Effect.tryPromise({',
        '  try: async () => {',
        "    const a = await fetch(u1, { method: 'GET' });",
        '    const b = await fetch(u2);',
        '    return [a, b];',
        '  },',
        '  catch: toErr,',
        '});',
      ),
    ),
    errors: [report('autoAirlock'), note('fetch'), note('fetch')],
    output: withHeader(
      lines(
        'airlock({ classify: toErr, retryOnError: false })(async () => {',
        "    const a = await fetch(u1, { method: 'GET' });",
        '    const b = await fetch(u2);',
        '    return [a, b];',
        '  });',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] Effect.promise gets the same note',
    code: withHeader('Effect.promise(() => fetch(url));'),
    errors: [report('autoAirlock'), note('fetch')],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => fetch(url));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] the old try declared the signal but did not pass it',
    code: withHeader('Effect.tryPromise({ try: (signal) => fetch(url), catch: toErr });'),
    errors: [report('autoAirlock'), note('fetch')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(({ signal }) => fetch(url));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a member send call gets the note with its own name',
    code: withHeader('Effect.tryPromise({ try: () => client.send(command), catch: toErr });'),
    errors: [report('autoAirlock'), note('send')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(() => client.send(command));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a call that already has a signal in its options gets no note (exceptional)',
    code: withHeader(
      'Effect.tryPromise({ try: () => fetch(url, { signal: AbortSignal.timeout(5000) }), catch: toErr });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(() => fetch(url, { signal: AbortSignal.timeout(5000) }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] options given as a variable get no note (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url, opts), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(() => fetch(url, opts));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] options with a spread get no note (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url, { ...opts }), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(() => fetch(url, { ...opts }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a method named fetch gets no note (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => client.fetch(url), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(() => client.fetch(url));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a signal binding in the callback changes nothing (exceptional)',
    code: withHeader(
      "Effect.tryPromise({ try: () => { const signal = other(); return fetch(url, { method: 'GET' }); }, catch: toErr });",
    ),
    errors: [report('autoAirlock'), note('fetch')],
    output: withHeader(
      "airlock({ classify: toErr, retryOnError: false })(() => { const signal = other(); return fetch(url, { method: 'GET' }); });",
    ),
  },
  {
    name: '[migrate-promise-interop][AS-11] Effect.promise with a signal parameter gets the object form',
    code: withHeader('Effect.promise((signal) => fetch(url, { signal }));'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(({ signal }) => fetch(url, { signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop][AS-12] a parameter with another name keeps its name inside the pattern',
    code: withHeader(
      'Effect.tryPromise({ try: (s) => sdk.send(cmd, { abortSignal: s }), catch: toErr });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retryOnError: false })(({ signal: s }) => sdk.send(cmd, { abortSignal: s }));',
    ),
  },
  {
    name: '[migrate-promise-interop][AS-12] Effect.promise with another parameter name keeps its name inside the pattern',
    code: withHeader('Effect.promise((s) => fetch(url, { signal: s }));'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(({ signal: s }) => fetch(url, { signal: s }));',
    ),
  },
  {
    name: '[migrate-promise-interop][AS-15] a callback with a finalizer and another signal name emits the object form',
    code: withHeader(
      lines(
        'Effect.callback<void>((resume, s) => {',
        '  const t = setTimeout(() => resume(Effect.succeed(undefined)), ms);',
        '  return Effect.sync(() => clearTimeout(t));',
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(({ signal: s }) => new Promise<void>((resolve) => {',
        '  const t = setTimeout(() => resolve(undefined), ms);',
        "  s.addEventListener('abort', () => clearTimeout(t), { once: true });",
        '}));',
      ),
    ),
  },
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
