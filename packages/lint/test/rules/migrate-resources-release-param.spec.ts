import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const SPEC =
  "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {";

/** The op the rule writes for `Effect.acquireUseRelease(open, (f) => read(f), <release>)` on line 2. */
const converted = (resourceLine: string): string =>
  withHeader(lines(SPEC, resourceLine, '  return await use(read(f.value));', '});'));

const invalid: InvalidCase[] = [
  {
    name: '[migrate-resources][T-1391] a release parameter named like the binding becomes f2 and the release body reads it',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: converted('  await using f = await use(resource(open, (f2) => { f2.close(); }));'),
  },
  {
    name: '[migrate-resources][T-1391] a shorthand read of the parameter keeps its property name',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => log({ f })));',
    ),
    errors: [report('autoResource')],
    output: converted('  await using f = await use(resource(open, (f2) => { log({ f: f2 }); }));'),
  },
  {
    name: '[migrate-resources][T-1391] the fresh name skips a name the file already declares',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
        'export const f2 = 0;',
      ),
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        SPEC,
        '  await using f = await use(resource(open, (f3) => { f3.close(); }));',
        '  return await use(read(f.value));',
        '});',
        'export const f2 = 0;',
      ),
    ),
  },
  {
    name: '[migrate-resources][T-1391] acquireRelease bound inside an op body renames the release parameter the same way',
    code: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  const conn = await use(Effect.acquireRelease(open, (conn) => Effect.sync(() => conn.end())));',
        '  return conn.id;',
        '});',
      ),
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  await using conn = await use(resource(open, (conn2) => { conn2.end(); }));',
        '  return conn.value.id;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources][T-1391] a release parameter with another name is kept (invalid)',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (handle) => Effect.sync(() => handle.close()));',
    ),
    errors: [report('autoResource')],
    output: converted(
      '  await using f = await use(resource(open, (handle) => { handle.close(); }));',
    ),
  },
  {
    name: '[migrate-resources][T-1391] a release body that declares the parameter name again stays a fallback (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => { const f = 1; keep(f); }));',
    ),
    errors: [report('fallbackRelease')],
    output: null,
  },
];

runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
