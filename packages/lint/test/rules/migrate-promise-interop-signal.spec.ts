import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

// Imports are not edited by the rule (D-YE-06); this header is prepended to code and output alike.
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const note = (name: string) => report('noteSignal', { name });

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop][T-1598] the airlock with the signal passed is stable (idempotent)',
    code: withHeader(
      'airlock({ classify: toErr, retryOnError: false })((signal) => fetch(url, { signal }));',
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
      'airlock({ classify: toErr, retryOnError: false })((signal) => fetch(url));',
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
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
