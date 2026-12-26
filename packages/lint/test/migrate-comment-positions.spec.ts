import { describe, expect, it } from '@rstest/core';
import type { ESLint, Rule } from 'eslint';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

interface Fixture {
  readonly rule: string;
  readonly code: string;
  readonly options?: readonly unknown[];
}

type CommentKind = 'line' | 'block';

interface Row {
  readonly id: string;
  readonly title: string;
  readonly fixture: Fixture;
  readonly gaps: readonly number[];
  readonly comment: CommentKind;
}

const FILENAME = 'src/sample.ts';
const MARKER = 'kept';
const COMMENTS: Readonly<Record<CommentKind, string>> = {
  line: `// ${MARKER}\n`,
  block: `/* ${MARKER} */`,
};
const BOTH: readonly CommentKind[] = ['line', 'block'];

const lines = (...rows: string[]): string => rows.join('\n');

const RESOURCES_HEADER = "import { Effect, Exit } from 'effect';";
const PIPE_HEADER = "import { Effect, Layer, Schedule, pipe } from 'effect';";
const SERVICES_HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';";
const LAYER_HEADER = "import { Context, Layer } from 'effect';";
const SCHEMA_HEADER = "import { Schema } from 'effect';";
const TIME_HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';";
const CORE_HEADER = "import { fakeClock, op, run } from '@better-effect/core';";

const resources = (code: string): Fixture => ({
  rule: 'migrate-resources',
  code: lines(RESOURCES_HEADER, code),
});

const opRelease = resources(
  'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { f.close(); }));',
);
const inlineAcquire = resources(
  "Effect.acquireUseRelease(op()(async () => { events.push('open'); return { events }; }), use, (h) => op()(async () => { h.events.push('close'); }));",
);
const namedOps = resources(
  "Effect.acquireUseRelease(op('open_L1')(async () => makeFile()), (f) => read(f), (f) => op('close_L1')(async () => { f.close(); }));",
);
const thisRelease = resources(
  'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { this.log(f); }));',
);

const standaloneLogger: Fixture = {
  rule: 'migrate-logging',
  code: lines(
    "import { Effect, Logger } from 'effect';",
    'export const collect = (lines: string[]): Logger.Logger<unknown, void> =>',
    '  Logger.make(({ message }) => {',
    '    lines.push(String(message));',
    '  });',
  ),
};

const sequencePipe: Fixture = {
  rule: 'migrate-pipe',
  code: lines(PIPE_HEADER, '(a, b).pipe(Effect.map(f));'),
};

const conditionalFilter: Fixture = {
  rule: 'migrate-schema',
  code: lines(
    SCHEMA_HEADER,
    "const notEmpty = Schema.makeFilter<string>((value) => (value.length > 0 ? true : 'Must not be empty'));",
  ),
};
const trimmedFilter: Fixture = {
  rule: 'migrate-schema',
  code: lines(
    SCHEMA_HEADER,
    "const check = Schema.makeFilter<string>((value) => (value.trim().startsWith('a') ? true : 'must start with a'));",
  ),
};

const compositionFunction: Fixture = {
  rule: 'migrate-services',
  code: lines(
    SERVICES_HEADER,
    'export function routerLayer<E>(backends: Layer.Layer<Backends, E>, delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb): Layer.Layer<Services, E> {',
    '  return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(backends));',
    '}',
  ),
};

const blockThunk = (thunk: string): Fixture => ({
  rule: 'migrate-services',
  code: lines(
    LAYER_HEADER,
    `export const live = Layer.sync(Table, ${thunk} {`,
    '  const client = open();',
    '  return { query: (input) => client.run(input) };',
    '});',
  ),
});

const renamedImport: Fixture = {
  rule: 'migrate-services',
  options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
  code: lines(
    SERVICES_HEADER,
    "import { Delivery, makeRequest } from './delivery.ts';",
    'export const live = Delivery.alb;',
  ),
};
const twoClassImport: Fixture = {
  rule: 'migrate-services',
  options: [
    {
      staticLayerImports: ['Delivery.alb:Delivery', 'Discovery.layer:Discovery'],
      serviceImports: ['Delivery', 'Discovery'],
    },
  ],
  code: lines(
    SERVICES_HEADER,
    "import { Delivery, Discovery } from './services.ts';",
    'export const live = [Delivery.alb, Discovery.layer];',
  ),
};

const defectChain: Fixture = {
  rule: 'migrate-error-handling',
  code: lines(
    "import { Cause } from 'effect';",
    'const text = (result: { defect: unknown }) => Cause.pretty(Cause.die(result.defect));',
  ),
};

const inlineOp: Fixture = {
  rule: 'migrate-gen',
  code: lines(
    "import { Cache, Clock, Duration, Effect } from 'effect';",
    'const outer = Effect.gen(function* () {',
    '  return yield* op<{ errors: Boom; deps: { db: Db }; note: string; run(): void }>()(async () => 1);',
    '});',
  ),
};

const clockEntry = (header: string, argument: string): Fixture => ({
  rule: 'migrate-time',
  options: [{ runtimeFactoryImports: ['makeRuntime'] }],
  code: lines(
    header,
    `function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(${argument}); }`,
  ),
});

const layerClock = clockEntry(TIME_HEADER, 'layer');
const coreLayerClock = clockEntry(lines(TIME_HEADER, CORE_HEADER), 'layer');
const coreDepsClock = clockEntry(lines(TIME_HEADER, CORE_HEADER), 'deps');

const CORE_GAPS: readonly number[] = [178, 179, 181, 184, 186, 188, 189];

const rowsOf = (
  id: string,
  title: string,
  fixture: Fixture,
  gaps: readonly number[],
  comments: readonly CommentKind[],
): Row[] => comments.map((comment) => ({ id, title, fixture, gaps, comment }));

const ROWS: readonly Row[] = [
  ...rowsOf('MRC-01', 'a release that is an op call', opRelease, [123], ['line']),
  ...rowsOf('MRC-01', 'a release after an inline op acquire', inlineAcquire, [182], ['line']),
  ...rowsOf('MRC-01', 'a release after named function ops', namedOps, [166], ['line']),
  ...rowsOf('MRC-01', 'a release that reads this', thisRelease, [125], ['line']),
  ...rowsOf('MRC-02', 'a standalone logger', standaloneLogger, [117], ['line']),
  ...rowsOf('MRC-03', 'a receiver in parentheses', sequencePipe, [62], ['line']),
  ...rowsOf('MRC-03', 'a receiver in parentheses', sequencePipe, [61, 62], ['block']),
  ...rowsOf('MRC-04', 'a filter body in parentheses', conditionalFilter, [88], BOTH),
  ...rowsOf('MRC-04', 'a filter that calls a string method', trimmedFilter, [85], BOTH),
  ...rowsOf('MRC-05', 'a composition function', compositionFunction, [231], ['line']),
  ...rowsOf('MRC-06', 'a block thunk of a sync layer', blockThunk('() =>'), [82], ['line']),
  ...rowsOf('MRC-07', 'an import of one class', renamedImport, [82, 84], BOTH),
  ...rowsOf('MRC-07', 'an import of two classes', twoClassImport, [82, 84], BOTH),
  ...rowsOf('MRC-08', 'the thrown value of a defect text', defectChain, [107, 108], BOTH),
  ...rowsOf('MRC-09', 'the deps of an inline op', inlineOp, [140, 142, 144, 147], BOTH),
  ...rowsOf(
    'MRC-10',
    'a clock entry next to a layer factory call',
    layerClock,
    [120, 121, 123, 126, 128, 130, 131],
    BOTH,
  ),
  ...rowsOf('MRC-10', 'a clock entry with core imports', coreLayerClock, CORE_GAPS, BOTH),
  ...rowsOf('MRC-10', 'a clock entry next to a deps factory call', coreDepsClock, CORE_GAPS, BOTH),
];

const rules: NonNullable<ESLint.Plugin['rules']> = rulesOf(plugin);

function linted(
  plugins: Record<string, ESLint.Plugin>,
  configured: Linter.RulesRecord,
): Linter.Config[] {
  return [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins,
      rules: configured,
    },
  ];
}

function commentsOf(code: string): readonly string[] | undefined {
  const seen: string[][] = [];
  const reader: Rule.RuleModule = {
    create: ({ sourceCode }) => ({
      Program: () => {
        seen.push(sourceCode.getAllComments().map((comment) => comment.value.trim()));
      },
    }),
  };
  const plugins = { probe: { rules: { reader } } };
  new Linter().verify(code, linted(plugins, { 'probe/reader': 'error' }), FILENAME);
  return seen[0];
}

function rewrite(fixture: Fixture, code: string): string {
  const id = `be/${fixture.rule}`;
  const config = linted({ be: { rules } }, { [id]: ['error', ...(fixture.options ?? [])] });
  return new Linter().verifyAndFix(code, config, FILENAME).output;
}

function outcomeAt({ fixture, comment }: Row, gap: number): string {
  const { code } = fixture;
  const marked = `${code.slice(0, gap)}${COMMENTS[comment]}${code.slice(gap)}`;
  if (commentsOf(marked) === undefined) return 'input does not parse';
  const found = commentsOf(rewrite(fixture, marked));
  if (found === undefined) return 'output does not parse';
  return `comment written ${String(found.filter((value) => value === MARKER).length)} times`;
}

describe('migrate rules with a comment inside the rewritten code', () => {
  for (const row of ROWS) {
    it(`[${row.id}] ${row.fixture.rule} writes a ${row.comment} comment once in ${row.title}`, () => {
      const outcomes = row.gaps.map((gap) => ({ gap, outcome: outcomeAt(row, gap) }));
      expect(outcomes).toStrictEqual(
        row.gaps.map((gap) => ({ gap, outcome: 'comment written 1 times' })),
      );
    });
  }

  it('[MRC-11] [regression] rewrites each fixture that holds no comment', () => {
    const fixtures = [...new Set(ROWS.map((row) => row.fixture))];
    const kept = fixtures.filter((fixture) => {
      const output = rewrite(fixture, fixture.code);
      return output === fixture.code || commentsOf(output) === undefined;
    });
    expect(kept).toStrictEqual([]);
  });

  it('[MRC-12] [regression] adds no second pair of parentheses to a pipe receiver', () => {
    const fixture: Fixture = {
      rule: 'migrate-pipe',
      code: lines(
        PIPE_HEADER,
        'async function run() { return (await load()).pipe(Effect.map(f)); }',
      ),
    };
    expect(rewrite(fixture, fixture.code)).toBe(
      lines(PIPE_HEADER, 'async function run() { return Effect.map(await load(), f); }'),
    );
  });

  it('[MRC-13] [regression] types a thunk whose type parameters hold parentheses', () => {
    const fixture = blockThunk('<Fn extends () => void>() =>');
    expect(rewrite(fixture, fixture.code)).toContain('<Fn extends () => void>(): Table => {');
  });
});
