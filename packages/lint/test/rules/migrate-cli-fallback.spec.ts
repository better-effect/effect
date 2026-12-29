import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const CLI_IMPORT = "import { Argument, Command, Flag } from 'effect/cli';";
const EFFECT_IMPORT = "import { Effect } from 'effect';";
const NODE_IMPORT = "import { NodeRuntime, NodeServices } from '@effect/platform-node';";
const CITTY_IMPORT = "import { defineCommand } from 'citty';";

const lines = (...rows: string[]): string => rows.join('\n');

const LEAF =
  "const deploy = Command.make('deploy', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });";

const unsupported = (
  name: string,
  use: string,
  code: string,
  line?: number,
  column?: number,
): InvalidCase => ({
  name,
  code,
  filename: FILENAME,
  errors: [
    line === undefined || column === undefined
      ? report('fallbackCliTree', { use })
      : reportAt('fallbackCliTree', line, column, { use }),
  ],
  output: null,
});

const keptLeaf = (name: string, ...binding: string[]): InvalidCase => ({
  name,
  code: lines(CLI_IMPORT, ...binding, LEAF),
  filename: FILENAME,
  errors: [report('autoCliTree')],
  output: lines(
    CLI_IMPORT,
    CITTY_IMPORT,
    ...binding,
    'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
    "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
  ),
});

const valid: ValidCase[] = [
  {
    name: '[migrate-cli][MC-12] a command tree of another library is not touched',
    code: lines(
      "import { Command } from './own-cli.ts';",
      "const app = Command.make('app', {}, () => {});",
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] a file that declares its own Command and Flag is not touched',
    code: lines(
      'const Command = { make: (name: string) => name };',
      'const Flag = { Boolean: (name: string) => name };',
      "const app = Command.make('app');",
      "const verbose = Flag.Boolean('verbose');",
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] a Flag imported from a package that is not Effect is not touched',
    code: lines("import { Flag } from 'cli-kit';", "const verbose = Flag.Boolean('verbose');"),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a type-only Command import builds no command',
    code: lines("import type { Command } from 'effect/cli';", 'export type App = Command;'),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a block binding hides the imported Command',
    code: lines(
      "import { Command } from 'effect/cli';",
      'function hidden(name: string): string {',
      '  const Command = { make: (label: string) => label };',
      '  return Command.make(name);',
      '}',
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a parameter hides the imported Command',
    code: lines(
      "import { Command } from 'effect/cli';",
      'function build(Command: { make(label: string): string }): string {',
      "  return Command.make('app');",
      '}',
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a block var hides the imported Command',
    code: lines(
      "import { Command } from 'effect/cli';",
      'function wrap(): string {',
      '  {',
      '    var Command = { make: (label: string) => label };',
      "    return Command.make('app');",
      '  }',
      '}',
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] an enum hides the imported Command',
    code: lines(
      "import { Command } from 'effect/cli';",
      'function wrap(): string {',
      '  enum Command {',
      "    make = 'make',",
      '  }',
      "  return Command.make('app');",
      '}',
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a namespace hides the imported Command',
    code: lines(
      "import { Command } from 'effect/cli';",
      'function wrap(): string {',
      '  namespace Command {',
      '    export function make(label: string): string {',
      '      return label;',
      '    }',
      '  }',
      "  return Command.make('app');",
      '}',
    ),
    filename: FILENAME,
  },
];

const invalid: InvalidCase[] = [
  unsupported(
    '[migrate-cli][MC-09] an integer flag has no rewrite and the tree stays',
    'Flag.Int',
    lines(
      "import { Command, Flag } from 'effect/cli';",
      "const port = Flag.Int('port');",
      "const serve = Command.make('serve', { port }, ({ port }) => { listen(port); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a wrapper member on a flag has no rewrite and the report sits on the outer member',
    'Flag.optional',
    lines(
      "import { Command, Flag } from 'effect/cli';",
      "const note = Flag.optional(Flag.String('note'));",
      "const say = Command.make('say', { note }, ({ note }) => { speak(note); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a literals argument has no rewrite and the tree stays',
    'Argument.Literals',
    lines(
      CLI_IMPORT,
      "const mode = Argument.Literals('mode', ['a', 'b']);",
      "const pick = Command.make('pick', { mode }, ({ mode }) => { choose(mode); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a command name that is not a string literal stays',
    'Command.make',
    lines(
      CLI_IMPORT,
      "const deploy = Command.make(NAME, { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a nested config record stays',
    'Command.make',
    lines(
      CLI_IMPORT,
      "const open = Command.make('open', { db: { host: Flag.String('host') } }, ({ db }) => { connect(db.host); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a flag const that two commands use stays and the report sits on its constructor',
    'Flag.Boolean',
    lines(
      CLI_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      "const build = Command.make('build', { verbose }, ({ verbose }) => { compile(verbose); });",
      "const test = Command.make('test', { verbose }, ({ verbose }) => { check(verbose); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a flag const that a place outside the config reads stays',
    'Flag.Boolean',
    lines(
      CLI_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      'log(verbose);',
      "const build = Command.make('build', { verbose }, ({ verbose }) => { compile(verbose); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] two unsupported uses in one file report only the first in source order',
    'Flag.Boolean',
    lines(
      CLI_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      'log(verbose);',
      "const other = Command.make('other', { verbose: Flag.Boolean('verbose') });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a command that is not a file-level const stays',
    'Command.make',
    lines(
      CLI_IMPORT,
      'function build() {',
      "  return Command.make('build', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { compile(verbose); });",
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] a leaf command without a handler stays',
    'Command.make',
    lines(
      CLI_IMPORT,
      "const deploy = Command.make('deploy', { verbose: Flag.Boolean('verbose') });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] [regression] a second run site stays and the report sits on its run call',
    'Command.run',
    lines(
      NODE_IMPORT,
      EFFECT_IMPORT,
      CLI_IMPORT,
      LEAF,
      "const other = Command.make('other', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { skip(verbose); });",
      "Command.run(deploy, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
      "Command.run(other, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] another runner of the run effect stays',
    'Command.run',
    lines(CLI_IMPORT, LEAF, "Effect.runPromise(Command.run(deploy, { version: '1.0.0' }));"),
  ),
  unsupported(
    '[migrate-cli][MC-09] [regression] two provided values that are not platform layers stay',
    'Effect.provide',
    lines(
      NODE_IMPORT,
      EFFECT_IMPORT,
      CLI_IMPORT,
      LEAF,
      "Command.run(deploy, { version: '1.0.0' }).pipe(Effect.provide(LayerA), Effect.provide(LayerB), NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] an existing citty import stays and the report sits on the first command',
    'Command.make',
    lines("import { defineCommand } from 'citty';", CLI_IMPORT, LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-09] [regression] an inline command in withSubcommands keeps the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app').pipe(Command.withSubcommands([Command.make('ship', {}, () => {})]));",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-10] an exported command is a reference across files and stays',
    'deploy',
    lines(CLI_IMPORT, `export ${LEAF}`),
  ),
  unsupported(
    '[migrate-cli][MC-10] an imported command inside withSubcommands is a reference across files and stays',
    'deploy',
    lines(
      CLI_IMPORT,
      "import { deploy } from './deploy.ts';",
      "const app = Command.make('app').pipe(Command.withSubcommands([deploy]));",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-10] export { app } names the cross-file reference',
    'app',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });",
      'export { app };',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-10] export default app names the cross-file reference',
    'app',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });",
      'export default app;',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-16] a file-level defineCommand binding keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'const defineCommand = () => {};', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a file-level runMain binding keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'const runMain = () => {};', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a file-level Deps binding keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'const Deps = {};', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a file-level runCli binding keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'const runCli = () => {};', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] an inner runCli binding still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(): void {', '  const runCli = () => {};', '}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(): void {',
      '  const runCli = () => {};',
      '}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] an enum named defineCommand keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "enum defineCommand { A = 'a' }", LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named defineCommand keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'namespace defineCommand { export const make = 1; }', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a var named defineCommand keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, '{', '  var defineCommand = 1;', '}', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named defineCommand still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(defineCommand: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(defineCommand: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] a free read of the proposed handler name gets a fresh name',
    code: lines(
      CLI_IMPORT,
      'function show(): unknown {',
      '  return appHandler;',
      '}',
      "const app = Command.make('app', {}, () => {});",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function show(): unknown {',
      '  return appHandler;',
      '}',
      'const appHandler2 = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler2>>) => defineCommand({ meta: { name: 'app' }, run: ({ args }) => runMain(appHandler2({ }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named appHandler gets a fresh handler name',
    code: lines(
      CLI_IMPORT,
      'function wrap(appHandler: unknown): void {}',
      "const app = Command.make('app', {}, () => {});",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(appHandler: unknown): void {}',
      'const appHandler2 = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler2>>) => defineCommand({ meta: { name: 'app' }, run: ({ args }) => runMain(appHandler2({ }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a var named appHandler gets a fresh handler name',
    code: lines(
      CLI_IMPORT,
      '{',
      '  var appHandler = 1;',
      '}',
      "const app = Command.make('app', {}, () => {});",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      '{',
      '  var appHandler = 1;',
      '}',
      'const appHandler2 = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler2>>) => defineCommand({ meta: { name: 'app' }, run: ({ args }) => runMain(appHandler2({ }), { deps }) });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] an enum named runMain keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "enum runMain { A = 'a' }", LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] an enum named runCli keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "enum runCli { A = 'a' }", LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] an enum named Deps keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "enum Deps { A = 'a' }", LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named Deps keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'namespace Deps { export const make = 1; }', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a var named Deps keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, '{', '  var Deps = 1;', '}', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named Deps still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(Deps: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(Deps: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] a type named ReturnType keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'type ReturnType<T> = T;', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a value named ReturnType still rewrites the command',
    code: lines(CLI_IMPORT, 'const ReturnType = 1;', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'const ReturnType = 1;',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] a type named Parameters keeps the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      'type Parameters<T> = never;',
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
    3,
    15,
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named ReturnType still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(ReturnType: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(ReturnType: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a var named ReturnType still rewrites the command',
    code: lines(CLI_IMPORT, '{', '  var ReturnType = 1;', '}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      '{',
      '  var ReturnType = 1;',
      '}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] an enum named ReturnType keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "enum ReturnType { A = 'a' }", LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named ReturnType keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'namespace ReturnType { export const make = 1; }', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a value named Parameters still rewrites the command',
    code: lines(
      CLI_IMPORT,
      'const Parameters = 1;',
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'const Parameters = 1;',
      'const childHandler = () => {};',
      "const child = (deps: Deps<ReturnType<typeof childHandler>>) => defineCommand({ meta: { name: 'child' }, run: ({ args }) => runMain(childHandler({ }), { deps }) });",
      "const app = (deps: Parameters<typeof child>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { child: child(deps) } });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a var named Parameters still rewrites the command',
    code: lines(
      CLI_IMPORT,
      '{',
      '  var Parameters = 1;',
      '}',
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      '{',
      '  var Parameters = 1;',
      '}',
      'const childHandler = () => {};',
      "const child = (deps: Deps<ReturnType<typeof childHandler>>) => defineCommand({ meta: { name: 'child' }, run: ({ args }) => runMain(childHandler({ }), { deps }) });",
      "const app = (deps: Parameters<typeof child>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { child: child(deps) } });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named Parameters still rewrites the command',
    code: lines(
      CLI_IMPORT,
      'function wrap(Parameters: unknown): void {}',
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(Parameters: unknown): void {}',
      'const childHandler = () => {};',
      "const child = (deps: Deps<ReturnType<typeof childHandler>>) => defineCommand({ meta: { name: 'child' }, run: ({ args }) => runMain(childHandler({ }), { deps }) });",
      "const app = (deps: Parameters<typeof child>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { child: child(deps) } });",
    ),
  },
  unsupported(
    '[migrate-cli][MC-16] an enum named Parameters keeps the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      "enum Parameters { A = 'a' }",
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named Parameters keeps the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      'namespace Parameters { export const make = 1; }',
      "const child = Command.make('child', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([child]));",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-16] a block-local runCli at the run site keeps the tree',
    'Command.run',
    lines(
      "import { NodeRuntime } from '@effect/platform-node';",
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      '{',
      '  const runCli = () => {};',
      "  Command.run(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-09] [regression] a type-only defineCommand import keeps the tree',
    'Command.make',
    lines("import type { defineCommand } from 'citty';", CLI_IMPORT, LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a type-only runMain import keeps the tree',
    'Command.make',
    lines("import type { runMain } from '@better-effect/core';", CLI_IMPORT, LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named runMain keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'namespace runMain { export const make = 1; }', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a var named runMain keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, '{', '  var runMain = 1;', '}', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a namespace named runCli keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'namespace runCli { export const make = 1; }', LEAF),
  ),
  unsupported(
    '[migrate-cli][MC-16] a var named runCli keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, '{', '  var runCli = 1;', '}', LEAF),
  ),
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named runMain still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(runMain: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(runMain: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-16] [regression] a parameter named runCli still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(runCli: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(runCli: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-23] [regression] an unrelated deps declaration still rewrites the command',
    code: lines(CLI_IMPORT, 'const deps = 1;', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'const deps = 1;',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-23] [regression] an unrelated args declaration still rewrites the command',
    code: lines(CLI_IMPORT, 'const args = 1;', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'const args = 1;',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-23] [regression] a parameter named deps still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(deps: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(deps: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-23] [regression] a parameter named args still rewrites the command',
    code: lines(CLI_IMPORT, 'function wrap(args: unknown): void {}', LEAF),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      'function wrap(args: unknown): void {}',
      'const deployHandler = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  keptLeaf(
    '[migrate-cli][MC-23] [regression] a var named deps still rewrites the command',
    '{',
    '  var deps = 1;',
    '}',
  ),
  keptLeaf(
    '[migrate-cli][MC-23] [regression] an enum named deps still rewrites the command',
    "enum deps { A = 'a' }",
  ),
  keptLeaf(
    '[migrate-cli][MC-23] [regression] a namespace named deps still rewrites the command',
    'namespace deps { export const make = 1; }',
  ),
  keptLeaf(
    '[migrate-cli][MC-23] [regression] a var named args still rewrites the command',
    '{',
    '  var args = 1;',
    '}',
  ),
  keptLeaf(
    '[migrate-cli][MC-23] [regression] an enum named args still rewrites the command',
    "enum args { A = 'a' }",
  ),
  keptLeaf(
    '[migrate-cli][MC-23] [regression] a namespace named args still rewrites the command',
    'namespace args { export const make = 1; }',
  ),
  unsupported(
    '[migrate-cli][MC-17] [regression] two commands in one declaration keep the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      "const ship = Command.make('ship', {}, () => {}), dock = Command.make('dock', {}, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] a flag that shares its declaration with another binding keeps the tree',
    'Flag.Boolean',
    lines(
      CLI_IMPORT,
      "const hidden = Flag.Boolean('hidden'), other = 1;",
      "const app = Command.make('app', { hidden }, ({ hidden }) => { paint(hidden); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] a command declared with let keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "let app = Command.make('app', {}, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-17] a command with a type annotation keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, "const app: Command.Command<string> = Command.make('app', {}, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-17] a typeof query of a command keeps the tree',
    'app',
    lines(CLI_IMPORT, "const app = Command.make('app', {}, () => {});", 'type App = typeof app;'),
    3,
    19,
  ),
  unsupported(
    '[migrate-cli][MC-17] a call that receives the command keeps the tree',
    'app',
    lines(CLI_IMPORT, "const app = Command.make('app', {}, () => {});", 'register(app);'),
    3,
    10,
  ),
  unsupported(
    '[migrate-cli][MC-18] a run statement inside a function keeps the tree',
    'Command.run',
    lines(
      NODE_IMPORT,
      CLI_IMPORT,
      LEAF,
      'function main() {',
      "  Command.run(deploy, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] a run statement inside a class method keeps the tree',
    'Command.run',
    lines(
      NODE_IMPORT,
      CLI_IMPORT,
      LEAF,
      'class Box {',
      '  main(): void {',
      "    Command.run(deploy, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
      '  }',
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] a computed Command make keeps the tree',
    "Command['make']",
    lines(CLI_IMPORT, "const app = Command['make']('app', {}, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-17] a computed Command make beside a supported command keeps the tree',
    "Command['make']",
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "const other = Command['make']('other', {}, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] a Command.make alias keeps the tree',
    'Command.make',
    lines(CLI_IMPORT, 'const make = Command.make;', "const app = make('app', {}, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-17] a Command.make alias beside a supported command keeps the tree',
    'Command.make',
    lines(
      CLI_IMPORT,
      'const make = Command.make;',
      "const other = Command.make('other', {}, () => {});",
      "const app = make('app', {}, () => {});",
    ),
    2,
    14,
  ),
  unsupported(
    '[migrate-cli][MC-17] an assignment to a command keeps the tree',
    'app',
    lines(CLI_IMPORT, "const app = Command.make('app', {}, () => {});", 'app = other;'),
    3,
    1,
  ),
  unsupported(
    '[migrate-cli][MC-17] a void read of a command keeps the tree',
    'app',
    lines(CLI_IMPORT, "const app = Command.make('app', {}, () => {});", 'void app;'),
    3,
    6,
  ),
  unsupported(
    '[migrate-cli][MC-17] a constructor read of a command keeps the tree',
    'app',
    lines(CLI_IMPORT, "const app = Command.make('app', {}, () => {});", 'new app();'),
    3,
    5,
  ),
  unsupported(
    '[migrate-cli][MC-17] an exported typeof of a command keeps the tree',
    'app',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'export type App = typeof app;',
    ),
    3,
    26,
  ),
  unsupported(
    '[migrate-cli][MC-17] a Flag.Flag union keeps the tree',
    'Flag.Flag',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'type Paint = Flag.Flag<boolean> | string;',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] an interface that extends Command.Command keeps the tree',
    'Command.Command',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'interface App extends Command.Command<string> {}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-17] a class that implements Command.Command keeps the tree',
    'Command.Command',
    lines(
      CLI_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'class App implements Command.Command<string> {}',
    ),
  ),
];

runRuleCases('migrate-cli', migrateCliRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
