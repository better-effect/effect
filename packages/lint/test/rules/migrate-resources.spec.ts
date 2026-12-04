import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../src/catalogue.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { rules } from '../../src/rules/index.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-resources] the converted call release is left alone by a second run',
    code: withHeader(
      'op()(async ({ use }) => { await using dir = await use(resource(makeTemp, async (dir) => { void await use(settle(shield(removeDir(dir)))); })); return dir.value; });',
    ),
  },
  {
    name: '[migrate-resources] already migrated',
    code: withHeader(
      'const f = op()(async ({ use }) => { await using r = await use(resource(open, close)); return r.value; });',
    ),
  },
  {
    name: '[migrate-resources] resource helpers of another library',
    code: withHeader(
      lines(
        'const pool = { acquireUseRelease: (a: unknown) => a, ensuring: (a: unknown) => a };',
        'pool.acquireUseRelease(1);',
        'pool.ensuring(2);',
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-resources] a release that is a helper call piped into ignore becomes an async release running the call',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => removeDir(dir).pipe(Effect.ignore));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the same release written as Effect.ignore(call) or as orElse(call, () => undefined)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(removeDir(dir)));',
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => orElse(removeDir(dir), () => undefined));',
      ),
    ),
    errors: [reportAt('autoResource', 2, 1), reportAt('autoResource', 3, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L3')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use with a statement before the final return keeps the statements and reads the binding as value',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(makeTemp, (dir) => { const file = join(dir, 'secret.txt'); return write(file); }, (dir) => Effect.sync(() => rm(dir)));",
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));',
        "  const file = join(dir.value, 'secret.txt');",
        '  return await use(write(file));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use inside a service member becomes an op named by file and line',
    filename: 'src/sample.ts',
    code: withHeader(
      'const secrets = { write: (id) => Effect.acquireUseRelease(makeTemp, (dir) => { return put(id, dir); }, (dir) => Effect.sync(() => rm(dir))) };',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const secrets = { write: (id) => op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof put>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof put>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));',
        '  return await use(put(id, dir.value));',
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use that returns early, has no final return or binds the resource name again falls back (exceptional)',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, (dir) => { if (dir.empty) { return none; } return read(dir); }, (dir) => Effect.sync(() => rm(dir)));',
        'Effect.acquireUseRelease(open, (dir) => { log(dir); }, (dir) => Effect.sync(() => rm(dir)));',
        'Effect.acquireUseRelease(open, (dir) => { const twice = (dir) => dir + dir; return read(twice(dir)); }, (dir) => Effect.sync(() => rm(dir)));',
      ),
    ),
    errors: [
      reportAt('fallbackResourceShape', 2, 1),
      reportAt('fallbackResourceShape', 3, 1),
      reportAt('fallbackResourceShape', 4, 1),
    ],
  },
  {
    name: '[migrate-resources] a release call that does not swallow its failure still falls back',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir));',
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.map(done)));',
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.retry(policy), Effect.ignore));',
        'Effect.acquireUseRelease(open, use, (dir) => orElse(removeDir(dir), () => 0));',
      ),
    ),
    errors: [
      reportAt('fallbackRelease', 2, 1),
      reportAt('fallbackRelease', 3, 1),
      reportAt('fallbackRelease', 4, 1),
      reportAt('fallbackRelease', 5, 1),
    ],
    output: null,
  },
  {
    name: '[migrate-resources] an ignored call release that also reads the exit argument keeps reporting the exit',
    code: withHeader(
      'Effect.acquireUseRelease(open, use, (dir, exit) => removeDir(dir).pipe(Effect.ignore));',
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] every release that reads the exit argument reports and keeps its text',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));',
        'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isSuccess(exit) ? rm(dir) : keep(dir));',
      ),
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1), reportAt('fallbackReleaseExit', 3, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] a release that is an already migrated op call becomes an async release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { f.close(); }));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, async (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the use step is an identifier, the binding comes from the release parameter',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, consume, (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof consume>>; deps: Deps<typeof open> & Deps<ReturnType<typeof consume>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(consume(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the use step is named use, the op context member is renamed',
    filename: 'src/sample.ts',
    code: withHeader('Effect.acquireUseRelease(open, use, (f) => Effect.sync(() => f.close()));'),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof use>>; deps: Deps<typeof open> & Deps<ReturnType<typeof use>> }>('sample_L2')(async ({ use: useOp }) => {",
        '  await using f = await useOp(resource(open, (f2) => { f2.close(); }));',
        '  return await useOp(use(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] acquireUseRelease with an ignored release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(Effect.sync(() => rm(dir))));',
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { try { rm(dir2); } catch {} }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that is a sync effect',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that returns a promise-yielding effect becomes an async release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(connect, (c) => query(c), (c) => Effect.promise(() => c.end()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof connect> | ErrorOf<ReturnType<typeof query>>; deps: Deps<typeof connect> & Deps<ReturnType<typeof query>> }>('sample_L2')(async ({ use }) => {",
        '  await using c = await use(resource(connect, async (c2) => { await c2.end(); }));',
        '  return await use(query(c.value));',
        '});',
      ),
    ),
  },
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
    name: '[migrate-resources] acquireRelease inside an op body binds an await using resource',
    code: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '  return conn.id;',
        '});',
      ),
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  await using conn = await use(resource(open, (c) => { c.end(); }));',
        '  return conn.value.id;',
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
    name: '[migrate-resources] an inline op acquire, a use parameter and a release arrow that returns an op call',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(op()(async () => { events.push('open'); return { events }; }), use, (h) => op()(async () => { h.events.push('close'); }));",
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof use>>; deps: Deps<ReturnType<typeof use>> }>('sample_L2')(async ({ use: useOp }) => {",
        "  await using h = await useOp(resource(op()(async () => { events.push('open'); return { events }; }), async (h2) => { h2.events.push('close'); }));",
        '  return await useOp(use(h.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release or acquire that is a named function op becomes a plain release',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(op('open_L1')(async () => makeFile()), (f) => read(f), (f) => op('close_L1')(async () => { f.close(); }));",
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof read>>; deps: Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        "  await using f = await use(resource(op('open_L1')(async () => makeFile()), async (f2) => { f2.close(); }));",
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] other op shapes as a release still fall back',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (f) => op()(function close_L1() { f.close(); }));',
        'Effect.acquireUseRelease(open, use, (f) => op()(async function* close_L2() { f.close(); }));',
        "Effect.acquireUseRelease(open, use, (f) => op('close_L3')(async (extra) => { f.close(); }));",
      ),
    ),
    errors: [report('fallbackRelease'), report('fallbackRelease'), report('fallbackRelease')],
    output: null,
  },
  {
    name: '[migrate-resources] an op release whose body uses this keeps its arrow thunk',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { this.log(f); }));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, async (f2) => { this.log(f2); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that reads the exit argument',
    code: withHeader(
      'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));',
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] a release that is not a function literal',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, closeIt);',
        'Effect.acquireUseRelease(open, use, makeCloser(cfg));',
      ),
    ),
    errors: [report('fallbackRelease'), report('fallbackRelease')],
    output: null,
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
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// The converted release is a form `better-effect check` accepts (T-1321, H7): every syntax rule of the
// recommended preset, `no-nested-run` first, reports nothing on the output.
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
