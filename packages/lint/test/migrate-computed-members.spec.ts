import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { rules } from '../src/rules/index.ts';
import { lintWith } from './support/parse.ts';

interface Found {
  readonly rule: string;
  readonly messageId: string | undefined;
  readonly line: number;
  readonly column: number;
  readonly output: string | null;
}

interface Spelling {
  readonly title: string;
  readonly imported: string;
  readonly dot: string;
  readonly computed: string;
  readonly rule: string;
  readonly messageId: string;
  readonly column: number;
  readonly output: string | null;
  readonly dotOutput?: string;
}

const MIGRATION_RULES: readonly string[] = Object.keys(rules).filter((name) =>
  name.startsWith('migrate-'),
);

const headerOf = (imported: string): string => `import { ${imported} } from 'effect';\n`;

function reportsOf(rule: string, code: string): readonly Found[] {
  const subject = rules[rule];
  assert(subject !== undefined, `no rule ${rule}`);
  return lintWith(subject, code).map(({ messageId, line, column, fix }) => {
    const output =
      fix === undefined
        ? null
        : `${code.slice(0, fix.range[0])}${fix.text}${code.slice(fix.range[1])}`;
    return { rule, messageId, line, column, output };
  });
}

const migrationReportsOf = (code: string): readonly Found[] =>
  MIGRATION_RULES.flatMap((rule) => reportsOf(rule, code));

const found = (
  rule: string,
  messageId: string,
  column: number,
  output: string | null = null,
): Found => ({ rule, messageId, line: 2, column, output });

const SPELLINGS: readonly Spelling[] = [
  {
    title: '[CME-01] a computed read of Option product gets the fallback of migrate-imports',
    imported: 'Option',
    dot: 'Option.product(a, b);',
    computed: "Option['product'](a, b);",
    rule: 'migrate-imports',
    messageId: 'fallbackMemberWithReplacement',
    column: 1,
    output: null,
  },
  {
    title: '[CME-02] a computed untyped Option some call is reported by migrate-option',
    imported: 'Option',
    dot: 'Option.some(1);',
    computed: "Option['some'](1);",
    rule: 'migrate-option',
    messageId: 'needsTypes',
    column: 1,
    output: null,
  },
  {
    title: '[CME-03] a computed Option some value is reported by migrate-option',
    imported: 'Option',
    dot: 'const f = Option.some;',
    computed: "const f = Option['some'];",
    rule: 'migrate-option',
    messageId: 'fallbackShape',
    column: 11,
    output: null,
  },
  {
    title: '[CME-04] a computed Cache get is rewritten by migrate-cache',
    imported: 'Cache',
    dot: 'Cache.get(cache, key);',
    computed: "Cache['get'](cache, key);",
    rule: 'migrate-cache',
    messageId: 'autoCacheGet',
    column: 1,
    output: 'cache(key);',
  },
  {
    title: '[CME-05] a computed Effect as is rewritten by migrate-combinators',
    imported: 'Effect',
    dot: 'Effect.as(x, 1);',
    computed: "Effect['as'](x, 1);",
    rule: 'migrate-combinators',
    messageId: 'autoCombinator',
    column: 1,
    output: 'map(x, () => 1);',
  },
  {
    title: '[CME-06] a computed Effect all is rewritten by migrate-concurrency',
    imported: 'Effect',
    dot: 'Effect.all([a, b]);',
    computed: "Effect['all']([a, b]);",
    rule: 'migrate-concurrency',
    messageId: 'autoAll',
    column: 1,
    output: 'all([a, b], { concurrency: 1 });',
  },
  {
    title: '[CME-07] a computed Effect result is rewritten by migrate-error-handling',
    imported: 'Effect',
    dot: 'Effect.result(x);',
    computed: "Effect['result'](x);",
    rule: 'migrate-error-handling',
    messageId: 'autoAsResult',
    column: 1,
    output: 'asResult(x);',
  },
  {
    title: '[CME-08] a computed Effect gen is rewritten by migrate-gen',
    imported: 'Effect',
    dot: 'const x = Effect.gen(function* () { return 1; });',
    computed: "const x = Effect['gen'](function* () { return 1; });",
    rule: 'migrate-gen',
    messageId: 'autoGen',
    column: 11,
    output: "const x = op('x')(async () => { return 1; });",
  },
  {
    title: '[CME-09] a computed Effect log is rewritten by migrate-logging',
    imported: 'Effect',
    dot: "const x = Effect.log('hello');",
    computed: "const x = Effect['log']('hello');",
    rule: 'migrate-logging',
    messageId: 'autoLog',
    column: 11,
    output:
      "const x = op<{ deps: { log: MigratedLogger } }>('x')(async ({ deps }) => { deps.log.info('hello'); });",
  },
  {
    title: '[CME-10] a computed pipe step is rewritten by migrate-pipe with its brackets kept',
    imported: 'Effect',
    dot: 'x.pipe(Effect.map(f));',
    computed: "x.pipe(Effect['map'](f));",
    rule: 'migrate-pipe',
    messageId: 'autoPipe',
    column: 1,
    output: "Effect['map'](x, f);",
    dotOutput: 'Effect.map(x, f);',
  },
  {
    title: '[CME-12] a computed Effect ensuring is rewritten by migrate-resources',
    imported: 'Effect',
    dot: 'Effect.ensuring(x, cleanup);',
    computed: "Effect['ensuring'](x, cleanup);",
    rule: 'migrate-resources',
    messageId: 'autoEnsuring',
    column: 1,
    output: [
      "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('file_L2')(async ({ use }) => {",
      '  try { return await use(x); } finally { await use(shield(cleanup)); }',
      '});',
    ].join('\n'),
  },
  {
    title: '[CME-13] a computed Effect runFork gets the fallback of migrate-run',
    imported: 'Effect',
    dot: 'Effect.runFork(background);',
    computed: "Effect['runFork'](background);",
    rule: 'migrate-run',
    messageId: 'fallbackRunFork',
    column: 1,
    output: null,
  },
  {
    title: '[CME-14] a computed Effect retry is rewritten by migrate-schedule',
    imported: 'Effect',
    dot: 'Effect.retry(x, { times: 3 });',
    computed: "Effect['retry'](x, { times: 3 });",
    rule: 'migrate-schedule',
    messageId: 'autoRetry',
    column: 1,
    output: 'retry(x, { times: 3, retryOnError: () => true });',
  },
  {
    title: '[CME-15] a computed Schema String is rewritten by migrate-schema',
    imported: 'Schema',
    dot: 'const name = Schema.String;',
    computed: "const name = Schema['String'];",
    rule: 'migrate-schema',
    messageId: 'autoString',
    column: 14,
    output: 'const name = z.string();',
  },
  {
    title: '[CME-16] a computed Schema Struct is rewritten by migrate-schema',
    imported: 'Schema',
    dot: 'const obj = Schema.Struct({ id: aField });',
    computed: "const obj = Schema['Struct']({ id: aField });",
    rule: 'migrate-schema',
    messageId: 'autoStruct',
    column: 13,
    output: 'const obj = z.object({ id: aField });',
  },
  {
    title: '[CME-17] a computed Layer mergeAll is rewritten by migrate-services',
    imported: 'Layer',
    dot: 'const deps = Layer.mergeAll(storeDeps, logLayer);',
    computed: "const deps = Layer['mergeAll'](storeDeps, logLayer);",
    rule: 'migrate-services',
    messageId: 'autoLayerMerge',
    column: 14,
    output: 'const deps = { ...storeDeps, ...logLayer };',
  },
  {
    title: '[CME-18] a computed Data TaggedError base is rewritten by migrate-tagged-error',
    imported: 'Data',
    dot: "class A extends Data.TaggedError('B') {}",
    computed: "class A extends Data['TaggedError']('B') {}",
    rule: 'migrate-tagged-error',
    messageId: 'autoTaggedError',
    column: 17,
    output: "class A extends NamedError('B') {}",
  },
  {
    title: '[CME-19] a computed Duration seconds is rewritten by migrate-time',
    imported: 'Duration',
    dot: 'const t = Duration.seconds(a + b);',
    computed: "const t = Duration['seconds'](a + b);",
    rule: 'migrate-time',
    messageId: 'autoDuration',
    column: 11,
    output: 'const t = (a + b) * 1_000;',
  },
];

describe('the migration rules on a computed read of an Effect member', () => {
  for (const spelling of SPELLINGS) {
    it(spelling.title, () => {
      const header = headerOf(spelling.imported);
      const reportWith = (output: string | null): readonly Found[] => [
        found(
          spelling.rule,
          spelling.messageId,
          spelling.column,
          output === null ? null : `${header}${output}`,
        ),
      ];
      expect({
        dot: migrationReportsOf(`${header}${spelling.dot}`),
        computed: migrationReportsOf(`${header}${spelling.computed}`),
      }).toStrictEqual({
        dot: reportWith(spelling.dotOutput ?? spelling.output),
        computed: reportWith(spelling.output),
      });
    });
  }

  it('[CME-11] a computed Effect promise is one airlock and keeps the note on the nested call', () => {
    const header = headerOf('Effect');
    const airlock = found(
      'migrate-promise-interop',
      'autoAirlock',
      1,
      `${header}airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => send(r));`,
    );
    expect({
      dot: migrationReportsOf(`${header}Effect.promise(() => send(r));`),
      computed: migrationReportsOf(`${header}Effect['promise'](() => send(r));`),
    }).toStrictEqual({
      dot: [airlock, found('migrate-promise-interop', 'noteSignal', 22)],
      computed: [airlock, found('migrate-promise-interop', 'noteSignal', 25)],
    });
  });

  it('[CME-20] [regression] a key that is no literal gets no member report', () => {
    const code = `${headerOf('Option')}Option[name](1);\nOption[some](2);`;
    expect(migrationReportsOf(code)).toStrictEqual([]);
  });

  it('[CME-21] two computed reads in one call are reported once each', () => {
    const header = headerOf('Option');
    expect({
      dot: migrationReportsOf(`${header}use(Option.some, Option.none);`),
      computed: migrationReportsOf(`${header}use(Option['some'], Option['none']);`),
    }).toStrictEqual({
      dot: [
        found('migrate-option', 'fallbackShape', 5),
        found('migrate-option', 'fallbackShape', 18),
      ],
      computed: [
        found('migrate-option', 'fallbackShape', 5),
        found('migrate-option', 'fallbackShape', 21),
      ],
    });
  });
});

describe('other rules on a computed read of an Effect member', () => {
  it('[CME-23] no-generator-ops reports a computed Effect gen', () => {
    const header = headerOf('Effect');
    const report = found('no-generator-ops', 'effectGen', 1);
    expect({
      dot: reportsOf('no-generator-ops', `${header}Effect.gen(function* () {});`),
      computed: reportsOf('no-generator-ops', `${header}Effect['gen'](function* () {});`),
    }).toStrictEqual({ dot: [report], computed: [report] });
  });

  it('[CME-24] no-duration-string rewrites the text given to a computed Effect sleep', () => {
    const header = headerOf('Effect');
    expect({
      dot: reportsOf('no-duration-string', `${header}Effect.sleep('5 seconds');`),
      computed: reportsOf('no-duration-string', `${header}Effect['sleep']('5 seconds');`),
    }).toStrictEqual({
      dot: [found('no-duration-string', 'durationString', 14, `${header}Effect.sleep(5_000);`)],
      computed: [
        found('no-duration-string', 'durationString', 17, `${header}Effect['sleep'](5_000);`),
      ],
    });
  });

  it('[CME-25] no-pipe-chains reports a computed pipe of the effect namespace', () => {
    const header = "import * as E from 'effect';\n";
    const report = found('no-pipe-chains', 'pipeChain', 1);
    expect({
      dot: reportsOf('no-pipe-chains', `${header}E.pipe(x, f);`),
      computed: reportsOf('no-pipe-chains', `${header}E['pipe'](x, f);`),
    }).toStrictEqual({ dot: [report], computed: [report] });
  });

  it('[CME-26] no-name-class-mismatch reports a computed TaggedError base', () => {
    const header = headerOf('Data');
    const report = found('no-name-class-mismatch', 'notTagged', 17);
    expect({
      dot: reportsOf('no-name-class-mismatch', `${header}class A extends Data.TaggedError('B') {}`),
      computed: reportsOf(
        'no-name-class-mismatch',
        `${header}class A extends Data['TaggedError']('B') {}`,
      ),
    }).toStrictEqual({ dot: [report], computed: [report] });
  });
});
