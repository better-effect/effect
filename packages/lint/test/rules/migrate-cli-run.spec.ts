import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const CLI_IMPORT = "import { Command, Flag } from 'effect/cli';";
const EFFECT_IMPORT = "import { Effect } from 'effect';";
const RUN_IMPORT = "import { defineCommand, runMain as runCli } from 'citty';";
const CITTY_IMPORT = "import { defineCommand } from 'citty';";

const lines = (...rows: string[]): string => rows.join('\n');
const crlfLines = (...rows: string[]): string => rows.join('\r\n');

const APP_IN =
  "const app = Command.make('app', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { start(verbose); });";

const appOut = (meta: string): readonly string[] => [
  'const appHandler = ({ verbose }: { readonly verbose: boolean }) => { start(verbose); };',
  `const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: ${meta}, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ verbose: args.verbose }), { deps }) });`,
];

const VERSIONED = "{ name: 'app', version: '1.0.0' }";

interface RunForm {
  readonly name: string;
  readonly platform: string;
  readonly statement: string;
  readonly call: string;
  readonly meta?: string;
}

const runForms: readonly RunForm[] = [
  {
    name: 'a pipe with the services layer and NodeRuntime.runMain gives empty deps',
    platform: 'NodeRuntime, NodeServices',
    statement:
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    call: 'app({})',
  },
  {
    name: 'NodeRuntime.runMain around a pipe with the context layer gives empty deps',
    platform: 'NodeContext, NodeRuntime',
    statement:
      "NodeRuntime.runMain(Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(NodeContext.layer)));",
    call: 'app({})',
  },
  {
    name: 'NodeRuntime.runMain around a data-first provide keeps the layer text as deps',
    platform: 'NodeRuntime',
    statement:
      "NodeRuntime.runMain(Effect.provide(Command.run(app, { version: '1.0.0' }), AppLayer));",
    call: 'app(AppLayer)',
  },
  {
    name: 'the data-last form of run on the command gives empty deps',
    platform: 'NodeRuntime, NodeServices',
    statement:
      "app.pipe(Command.run({ version: '1.0.0' }), Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    call: 'app({})',
  },
  {
    name: 'nothing provided gives empty deps',
    platform: 'NodeRuntime',
    statement: "Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    call: 'app({})',
  },
  {
    name: 'one other layer next to the services layer is the deps and the services layer is dropped',
    platform: 'NodeRuntime, NodeServices',
    statement:
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(AppLayer), Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    call: 'app(AppLayer)',
  },
  {
    name: 'a version that is not a literal moves into meta as written',
    platform: 'NodeRuntime',
    statement: 'Command.run(app, { version: VERSION }).pipe(NodeRuntime.runMain);',
    call: 'app({})',
    meta: "{ name: 'app', version: VERSION }",
  },
];

function runCase(form: RunForm): InvalidCase {
  return {
    name: `[migrate-cli][MC-05] ${form.name}`,
    code: lines(
      `import { ${form.platform} } from '@effect/platform-node';`,
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      form.statement,
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(form.meta ?? VERSIONED),
      `await runCli(${form.call});`,
    ),
  };
}

const importForms: readonly {
  readonly name: string;
  readonly imports: readonly string[];
  readonly app: string;
}[] = [
  { name: 'named imports from effect/cli', imports: [CLI_IMPORT], app: APP_IN },
  {
    name: 'named imports from effect/unstable/cli',
    imports: ["import { Command, Flag } from 'effect/unstable/cli';"],
    app: APP_IN,
  },
  {
    name: 'a namespace import of effect/cli',
    imports: ["import * as Cli from 'effect/cli';"],
    app: "const app = Cli.Command.make('app', { verbose: Cli.Flag.Boolean('verbose') }, ({ verbose }) => { start(verbose); });",
  },
  {
    name: 'namespace imports of the per-module subpaths',
    imports: [
      "import * as Command from 'effect/unstable/cli/Command';",
      "import * as Flag from 'effect/unstable/cli/Flag';",
    ],
    app: APP_IN,
  },
  {
    name: 'named imports of the per-module subpaths',
    imports: [
      "import { Command } from 'effect/unstable/cli/Command';",
      "import { Flag } from 'effect/unstable/cli/Flag';",
    ],
    app: APP_IN,
  },
  {
    name: 'renamed named imports',
    imports: ["import { Command as Cmd, Flag as Fl } from 'effect/cli';"],
    app: "const app = Cmd.make('app', { verbose: Fl.Boolean('verbose') }, ({ verbose }) => { start(verbose); });",
  },
];

const importCase = (form: (typeof importForms)[number]): InvalidCase => ({
  name: `[migrate-cli][MC-08] ${form.name} give the same output`,
  code: lines(...form.imports, form.app),
  filename: FILENAME,
  errors: [report('autoCliTree')],
  output: lines(...form.imports, CITTY_IMPORT, ...appOut("{ name: 'app' }")),
});

const PLATFORM_FIXTURE = lines(
  EFFECT_IMPORT,
  CLI_IMPORT,
  APP_IN,
  "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(AppLayer), NodeRuntime.runMain);",
);

const invalid: InvalidCase[] = [
  ...runForms.map(runCase),
  {
    name: '[migrate-cli][MC-06] a platform-node specifier that only the run statement used is removed and the others stay',
    code: lines(
      "import { NodeFileSystem, NodeHttpClient, NodeRuntime } from '@effect/platform-node';",
      PLATFORM_FIXTURE,
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      "import { NodeFileSystem, NodeHttpClient } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'await runCli(app(AppLayer));',
    ),
  },
  {
    name: '[migrate-cli][MC-06] a platform-node specifier that another statement still reads stays',
    code: lines(
      "import { NodeRuntime, NodeServices } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      'const services = NodeServices.layer;',
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      "import { NodeServices } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      'const services = NodeServices.layer;',
      ...appOut(VERSIONED),
      'await runCli(app({}));',
    ),
  },
  {
    name: '[migrate-cli][MC-21] a local NodeServices layer is kept as deps',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      'const NodeServices = { layer: Own };',
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      'const NodeServices = { layer: Own };',
      ...appOut(VERSIONED),
      'await runCli(app(NodeServices.layer));',
    ),
  },
  {
    name: '[migrate-cli][MC-21] an unbound Effect.provide keeps the tree',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(AppLayer), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'Effect.provide' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-05] [regression] a renamed NodeRuntime still runs the command',
    code: lines(
      "import { NodeRuntime as NR } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(NR.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'await runCli(app({}));',
    ),
  },
  {
    name: '[migrate-cli][MC-05] [regression] a run statement inside an if block is rewritten',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      'if (ready) {',
      "  Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
      '}',
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'if (ready) {',
      '  await runCli(app({}));',
      '}',
    ),
  },
  {
    name: '[migrate-cli][MC-05] [regression] a run statement inside a nested if block is rewritten',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      'if (ready) {',
      '  if (ship) {',
      "    Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
      '  }',
      '}',
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'if (ready) {',
      '  if (ship) {',
      '    await runCli(app({}));',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-cli][MC-09] [regression] a namespace import of NodeRuntime keeps the tree',
    code: lines(
      "import * as NodeRuntime from '@effect/platform-node/NodeRuntime';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'Command.run' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-08] a type import of Flag stays while the command is rewritten',
    code: lines(
      "import { type Flag, Command } from 'effect/cli';",
      'type Paint = Flag.Flag<boolean>;',
      "const app = Command.make('app', {}, () => {});",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      "import { type Flag, Command } from 'effect/cli';",
      CITTY_IMPORT,
      'type Paint = Flag.Flag<boolean>;',
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-05] [regression] a shorthand version moves into meta as written',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      'Command.run(app, { version }).pipe(NodeRuntime.runMain);',
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut("{ name: 'app', version: version }"),
      'await runCli(app({}));',
    ),
  },
  {
    name: '[migrate-cli][MC-05][MCS-172] [regression] only an app layer is passed as deps',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(AppLayer), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'await runCli(app(AppLayer));',
    ),
  },
  {
    name: '[migrate-cli][MC-23] [regression] config.deps stays beside an unrelated deps declaration',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      'const deps = 1;',
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(config.deps), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      'const deps = 1;',
      ...appOut(VERSIONED),
      'await runCli(app(config.deps));',
    ),
  },
  {
    name: '[migrate-cli][MC-23] a grouped version sequence stays grouped',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      'Command.run(app, { version: (record(), VERSION) }).pipe(NodeRuntime.runMain);',
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut("{ name: 'app', version: (record(), VERSION) }"),
      'await runCli(app({}));',
    ),
  },
  {
    name: '[migrate-cli][MC-23] a grouped deps sequence stays grouped',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide((record(), AppLayer)), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      RUN_IMPORT,
      ...appOut(VERSIONED),
      'await runCli(app((record(), AppLayer)));',
    ),
  },
  {
    name: '[migrate-cli][MC-05][MCS-186] a merged platform layer keeps the tree',
    code: lines(
      EFFECT_IMPORT,
      CLI_IMPORT,
      "import { NodeRuntime, NodeServices } from '@effect/platform-node';",
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(Layer.merge(NodeServices.layer, Own)), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'Layer.merge(NodeServices.layer, Own)' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-05][MCS-187] a mergeAll platform layer keeps the tree',
    code: lines(
      "import { NodeRuntime, NodeContext } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(Layer.mergeAll(Own, NodeContext.layer)), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'Layer.mergeAll(Own, NodeContext.layer)' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-05][MCS-188] a nested renamed platform merge keeps the tree',
    code: lines(
      "import { NodeRuntime, NodeServices as Services, NodeContext as Context } from '@effect/platform-node';",
      EFFECT_IMPORT,
      CLI_IMPORT,
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(Layer.merge(Services.layer, Layer.merge(Own, Context.layer))), NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [
      report('fallbackCliTree', {
        use: 'Layer.merge(Services.layer, Layer.merge(Own, Context.layer))',
      }),
    ],
    output: null,
  },
  {
    name: '[migrate-cli][MC-06][MC-07][MCS-192] a last platform import is removed whole and the citty import follows the surviving import',
    code: lines(
      CLI_IMPORT,
      "import { NodeRuntime } from '@effect/platform-node';",
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(CLI_IMPORT, RUN_IMPORT, ...appOut(VERSIONED), 'await runCli(app({}));'),
  },
  {
    name: '[migrate-cli][MC-06][MC-07][MCS-193] a last platform import is trimmed and CRLF line endings are kept',
    code: crlfLines(
      CLI_IMPORT,
      "import { NodeFileSystem, NodeRuntime } from '@effect/platform-node';",
      'const files = NodeFileSystem.layer;',
      APP_IN,
      "Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: crlfLines(
      CLI_IMPORT,
      "import { NodeFileSystem } from '@effect/platform-node';",
      RUN_IMPORT,
      'const files = NodeFileSystem.layer;',
      ...appOut(VERSIONED),
      'await runCli(app({}));',
    ),
  },
  {
    name: '[migrate-cli][MC-05][MC-15] a quote in a command name and in a flag name of a run stays escaped',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      CLI_IMPORT,
      "const app = Command.make('it\\'s', { note: Flag.String('o\\'clock') }, ({ note }) => { show(note); });",
      "Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      RUN_IMPORT,
      'const appHandler = ({ note }: { readonly note: string }) => { show(note); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'it\\'s', version: '1.0.0' }, args: { 'o\\'clock': { type: 'string', required: true } }, run: ({ args }) => runMain(appHandler({ note: args['o\\'clock'] }), { deps }) });",
      'await runCli(app({}));',
    ),
  },
  ...importForms.map(importCase),
];

runRuleCases(
  'migrate-cli',
  migrateCliRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
