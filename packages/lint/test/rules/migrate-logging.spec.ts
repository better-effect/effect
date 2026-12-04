import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect, Logger } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
// T-1271 scenarios also import `Layer` from effect.
const LAYER_HEADER = "import { Effect, Layer, Logger } from 'effect';\n";
const withLayer = (code: string): string => `${LAYER_HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-logging] console logging that is not Effect logging',
    code: withHeader(
      lines('const emit = Effect.sync(() => console.log(line));', "console.info('boot');"),
    ),
  },
  {
    name: '[migrate-logging] already migrated',
    code: withHeader(
      "const made = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
    ),
  },
  {
    name: '[migrate-logging] a log method of another library',
    code: lines("import { Effect } from './local-effect';", "Effect.log('not ours');"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-logging] a standalone Logger.make returned from a function becomes a MigratedLogger',
    code: withHeader(
      lines(
        'export const collect = (lines: string[]): Logger.Logger<unknown, void> =>',
        '  Logger.make(({ message }) => {',
        '    lines.push(String(message));',
        '  });',
      ),
    ),
    errors: [reportAt('autoLogger', 3, 3)],
    output: withHeader(
      lines(
        'export const collect = (lines: string[]): MigratedLogger => {',
        '  const write = (message: string) => {',
        '    lines.push(String(message));',
        '  };',
        '  return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-logging] Effect.log inside an op body becomes deps.log.info and the spec gains log',
    code: withHeader(
      lines(
        'const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {',
        '  await use(Effect.log(`created ${id}`));',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: withHeader(
      lines(
        'const made = op<{ deps: { stripe: Stripe; log: MigratedLogger } }>()(async ({ deps }) => {',
        '  deps.log.info(`created ${id}`);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] the spec is a type query, a type query with errors, or missing',
    code: withHeader(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {',
        '  const v = await use(load);',
        "  await use(Effect.log('loaded'));",
        '  return v;',
        '});',
        'const b = op()(async ({ use }) => {',
        "  await use(Effect.log('hello'));",
        '});',
      ),
    ),
    errors: [report('autoLog'), report('autoLog')],
    output: withHeader(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {',
        '  const v = await use(load);',
        "  deps.log.info('loaded');",
        '  return v;',
        '});',
        'const b = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.info('hello');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] level-specific log functions map to their level',
    code: withHeader(
      lines(
        'const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {',
        "  await use(Effect.logDebug('d'));",
        "  await use(Effect.logTrace('t'));",
        "  await use(Effect.logInfo('i'));",
        "  await use(Effect.logWarning('slow'));",
        '  await use(Effect.logError(`failed ${id}`));',
        "  await use(Effect.logFatal('dead'));",
        '});',
      ),
    ),
    errors: [
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
    ],
    output: withHeader(
      lines(
        'const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.debug('d');",
        "  deps.log.debug('t');",
        "  deps.log.info('i');",
        "  deps.log.warn('slow');",
        '  deps.log.error(`failed ${id}`);',
        "  deps.log.error('dead');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Effect.log outside an op body becomes a standalone op using deps.log',
    filename: 'src/sample.ts',
    code: withHeader("const note = Effect.log('hello');"),
    errors: [report('autoLog')],
    output: withHeader(
      "const note = op<{ deps: { log: MigratedLogger } }>('note')(async ({ deps }) => { deps.log.info('hello'); });",
    ),
  },
  {
    name: '[migrate-logging] structured arguments become a message and a fields object',
    code: withHeader(
      lines(
        'const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {',
        "  await use(Effect.log('a', 'b', { id }));",
        "  await use(Effect.logWarning('bad', reason));",
        '});',
      ),
    ),
    errors: [report('autoLog'), report('autoLog')],
    output: withHeader(
      lines(
        'const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.info('a b', { id });",
        '  deps.log.warn(`bad ${String(reason)}`);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Logger.layer with a custom Logger.make becomes a factory entry',
    code: withHeader(
      'const logLayer = Logger.layer([Logger.make(({ message }) => console.log(String(message)))]);',
    ),
    errors: [report('autoLogger')],
    output: withHeader(
      lines(
        'const logLayer = {',
        '  log: () => {',
        '    const write = (message: string) => console.log(String(message));',
        '    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '  },',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-logging] annotateLogs with an object literal becomes a child logger',
    filename: 'src/sample.ts',
    code: withHeader("const tagged = Effect.annotateLogs(body, { k: 'v' });"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        "const tagged = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>('tagged')(async ({ use, deps }) => {",
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] withLogSpan and annotateLogs with computed attributes',
    code: withHeader(
      lines(
        "const a = Effect.withLogSpan(body, 'span');",
        'const b = Effect.annotateLogs(body, attrs);',
      ),
    ),
    errors: [report('fallbackLogAnnotation'), report('fallbackLogAnnotation')],
    output: null,
  },
  {
    name: '[migrate-logging] a custom logger that reads the log level',
    code: withHeader(
      'const l = Logger.layer([Logger.make(({ logLevel, message }) => console.log(logLevel.label, String(message)))]);',
    ),
    errors: [report('fallbackLogger')],
    output: null,
  },
  {
    name: '[migrate-logging] Logger.layer over a logger value that is not an inline Logger.make becomes a factory entry',
    code: withHeader('const logLayer = Logger.layer([collectLogs(lines)]);'),
    errors: [reportAt('autoLogger', 2, 18)],
    output: withHeader('const logLayer = { log: () => collectLogs(lines) };'),
  },
  {
    name: '[migrate-logging] the return annotation of the function gains the log dependency together with the op spec',
    code: lines(
      "import { Effect } from 'effect';",
      'export const loggedLoad = (id: string): Op<string, never, { store: Store }> =>',
      '  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {',
      '    const name = await use(load(id));',
      '    await use(Effect.logInfo(`loaded ${name}`));',
      '    return name;',
      '  });',
    ),
    errors: [reportAt('autoLog', 5, 15)],
    output: lines(
      "import { Effect } from 'effect';",
      'export const loggedLoad = (id: string): Op<string, never, { store: Store } & { log: MigratedLogger }> =>',
      '  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {',
      '    const name = await use(load(id));',
      '    deps.log.info(`loaded ${name}`);',
      '    return name;',
      '  });',
    ),
  },
  {
    name: '[migrate-logging] Logger.layer provided as deps holds the logger itself, not a factory',
    code: withHeader('const logged = Effect.provide(p, Logger.layer([collectLogs(lines)]));'),
    errors: [reportAt('autoLogger', 2, 34)],
    output: withHeader('const logged = Effect.provide(p, { log: collectLogs(lines) });'),
  },
  {
    name: '[migrate-logging] an annotateLogs op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', "Effect.annotateLogs(body, { k: 'v' });")),
    errors: [reportAt('autoLogChild', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        "op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>('sample_L3')(async ({ use, deps }) => {",
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] an annotateLogs op as an object property value takes the property key',
    filename: 'src/sample.ts',
    code: withHeader("const jobs = { tagged: Effect.annotateLogs(body, { k: 'v' }) };"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        "const jobs = { tagged: op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>('tagged')(async ({ use, deps }) => {",
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-logging] a standalone log op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', "Effect.log('hello');")),
    errors: [reportAt('autoLog', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        "op<{ deps: { log: MigratedLogger } }>('sample_L3')(async ({ deps }) => { deps.log.info('hello'); });",
      ),
    ),
  },
  {
    name: '[migrate-logging] a name the body already mentions gets the Op suffix',
    filename: 'src/sample.ts',
    code: withHeader("const deps = Effect.annotateLogs(body, { k: 'v' });"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        "const deps = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>('depsOp')(async ({ use, deps }) => {",
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Logger.layer inside a Layer.merge that is the provide deps holds the logger itself',
    code: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));',
    ),
    errors: [reportAt('autoLogger', 2, 55)],
    output: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, { log: collectLogs(lines) }));',
    ),
  },
  {
    name: '[migrate-logging] the pipe form with a data-last Effect.provide holds the logger itself, with or without a merge',
    code: withLayer(
      lines(
        'const logged = p.pipe(Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)]))));',
        'const quiet = p.pipe(Effect.provide(Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const logged = p.pipe(Effect.provide(Layer.merge(okStore, { log: collectLogs(lines) })));',
        'const quiet = p.pipe(Effect.provide({ log: collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a nested merge and a mergeAll that are the provide deps hold the logger itself',
    code: withLayer(
      lines(
        'const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, Logger.layer([collectLogs(lines)]))));',
        'const all = Effect.provide(p, Layer.mergeAll(a, b, Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, { log: collectLogs(lines) })));',
        'const all = Effect.provide(p, Layer.mergeAll(a, b, { log: collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a custom Logger.make layer inside a provided merge holds the logger itself',
    code: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([Logger.make(({ message }) => console.log(String(message)))])));',
    ),
    errors: [report('autoLogger')],
    output: withLayer(
      lines(
        'const logged = Effect.provide(p, Layer.merge(okStore, {',
        '  log: (() => {',
        '    const write = (message: string) => console.log(String(message));',
        '    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '  })(),',
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a merge that is not the provide deps keeps the factory entry',
    code: withLayer(
      lines(
        'const live = Layer.merge(okStore, Logger.layer([collectLogs(lines)]));',
        'const odd = Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)])), deps);',
        'const wrapped = Effect.provide(p, withTracing(Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const live = Layer.merge(okStore, { log: () => collectLogs(lines) });',
        'const odd = Effect.provide(Layer.merge(okStore, { log: () => collectLogs(lines) }), deps);',
        'const wrapped = Effect.provide(p, withTracing({ log: () => collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a local Layer object is not an effect merge',
    code: withHeader(
      lines(
        'const Layer = { merge: (a: unknown, b: unknown) => [a, b] };',
        'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger')],
    output: withHeader(
      lines(
        'const Layer = { merge: (a: unknown, b: unknown) => [a, b] };',
        'const logged = Effect.provide(p, Layer.merge(okStore, { log: () => collectLogs(lines) }));',
      ),
    ),
  },
];

runRuleCases(
  'migrate-logging',
  migrateLoggingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
