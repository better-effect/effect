import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../src/catalogue.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { rules } from '../../src/rules/index.ts';

const HEADER = "import { Effect, Exit } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-resources] ensuring runs the cleanup shielded in a finally block',
    filename: 'src/sample.ts',
    code: withHeader('Effect.ensuring(x, cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] scoped body with a resource and a finalizer',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const job = Effect.scoped(op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '  await use(Effect.addFinalizer(() => Effect.sync(() => audit(conn))));',
        '  return await use(query(conn));',
        '}));',
      ),
    ),
    errors: [report('autoScoped'), report('autoResource'), report('autoFinalizer')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  await using conn = await use(resource(open, (c) => { c.end(); }));',
        "  await using finalizer = await use(resource(op('sample_L4')(async () => undefined), () => { audit(conn.value); }));",
        '  return await use(query(conn.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] scoped around an identifier is the identifier',
    code: withHeader('export const main = Effect.scoped(job);'),
    errors: [report('autoScoped')],
    output: withHeader('export const main = job;'),
  },
  {
    name: '[migrate-resources] the op takes the name of the const it is initialised to (SP-15)',
    filename: 'src/sample.ts',
    code: withHeader(
      'const load = Effect.acquireUseRelease(open, (g) => read(g), (g) => Effect.sync(() => g.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const load = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('load')(async ({ use }) => {",
        '  await using g = await use(resource(open, (g2) => { g2.close(); }));',
        '  return await use(read(g.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a name the body already mentions gets the Op suffix',
    filename: 'src/sample.ts',
    code: withHeader(
      'const f = Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const f = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('fOp')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] ensuring in an arrow-bound const takes the const name',
    filename: 'src/sample.ts',
    code: withHeader('const guarded = () => Effect.ensuring(x, cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "const guarded = () => op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('guarded')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] ensuring as an object property value takes the property key',
    filename: 'src/sample.ts',
    code: withHeader('const jobs = { run: Effect.ensuring(x, cleanup) };'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "const jobs = { run: op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('run')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-resources] an op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', 'Effect.ensuring(x, cleanup);')),
    errors: [reportAt('autoEnsuring', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L3')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] an op whose body uses this keeps its arrow',
    filename: 'src/sample.ts',
    code: withHeader('Effect.ensuring(load(this.id), cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {",
        '  try { return await use(load(this.id)); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
];

runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const CONVERTED_RELEASE = lines(
  "import { op, resource, settle, shield } from '@better-effect/core';",
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "export const cleaned = op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('cleaned')(async ({ use }) => {",
  '  await using dir = await use(resource(makeTemp, async (dir) => { void await use(settle(shield(removeDir(dir)))); }));',
  '  return await use(write(dir.value));',
  '});',
);
const recommendedIds: string[] = CATALOGUE.filter(
  (row) =>
    row.presets.includes('recommended') &&
    row.status === 'built' &&
    row.kind !== 'borrowed' &&
    row.needs !== 'types' &&
    rules[row.id] !== undefined,
).map((row) => row.id);

describe('migrate-resources converted release is accepted by the recommended preset', () => {
  it('[migrate-resources] the recommended preset has syntax rules to check against, no-nested-run among them', () => {
    expect(recommendedIds).toContain('no-nested-run');
  });
});

for (const id of recommendedIds) {
  const rule = rules[id];
  if (rule !== undefined) {
    runRuleCases(
      `migrate-resources output under ${id}`,
      rule,
      {
        valid: [
          {
            name: `[migrate-resources] the converted swallowing release is clean under ${id}`,
            code: CONVERTED_RELEASE,
            filename: 'src/sample.ts',
          },
        ],
        invalid: [],
      },
      { hosts: ['eslint'] },
    );
  }
}

describe('migrate-resources message text', () => {
  it('[migrate-resources] the exit-release hint reads the result by kind', () => {
    const fix = rowOf('migrate-resources')?.messages['fallbackReleaseExit']?.fix ?? '';
    expect(fix).toContain('`kind`');
    expect(fix).toContain('`Result`');
    expect(fix).toContain('#resources');
  });

  it('[migrate-resources] no message names the retired outcome type (exceptional)', () => {
    const texts = Object.values(rowOf('migrate-resources')?.messages ?? {}).flatMap((m) => [
      m.what,
      m.fix,
    ]);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(text).not.toMatch(/outcome/i);
  });
});
