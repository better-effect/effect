import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const CLI_IMPORT = "import { Argument, Command, Flag } from 'effect/cli';";
const FLAG_IMPORT = "import { Command, Flag } from 'effect/cli';";
const CITTY_IMPORT = "import { defineCommand } from 'citty';";

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-cli][MC-01] a string flag with no command around it is left to migrate-imports',
    code: lines("import { Flag } from 'effect/cli';", "const token = Flag.String('token');"),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-01] a boolean flag with no command around it is left to migrate-imports',
    code: lines("import { Flag } from 'effect/cli';", "const verbose = Flag.Boolean('verbose');"),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-01] a literals flag with no command around it is left to migrate-imports',
    code: lines(
      "import { Flag } from 'effect/cli';",
      "const mode = Flag.Literals('mode', ['fast', 'safe']);",
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-01] a string argument with no command around it is left to migrate-imports',
    code: lines(
      "import { Argument } from 'effect/cli';",
      "const target = Argument.String('target');",
    ),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a citty file with only a flag is left unchanged',
    code: lines(
      "import { defineCommand } from 'citty';",
      "import { Flag } from 'effect/cli';",
      "const verbose = Flag.Boolean('verbose');",
    ),
    filename: FILENAME,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cli][MC-01][MC-07] a leaf command with literal, boolean and positional flag consts is hoisted and written as defineCommand',
    code: lines(
      CLI_IMPORT,
      "const env = Flag.Literals('env', ['staging', 'prod']);",
      "const dryRun = Flag.Boolean('dry-run');",
      "const target = Argument.String('target');",
      "const deploy = Command.make('deploy', { env, dryRun, target }, ({ env, dryRun, target }) => { release(env, dryRun, target); });",
    ),
    filename: FILENAME,
    errors: [reportAt('autoCliTree', 5, 16)],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      "const deployHandler = ({ env, dryRun, target }: { readonly env: 'staging' | 'prod'; readonly dryRun: boolean; readonly target: string }) => { release(env, dryRun, target); };",
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { env: { type: 'enum', options: ['staging', 'prod'], required: true }, 'dry-run': { type: 'boolean', default: false }, target: { type: 'positional', required: true } }, run: ({ args }) => runMain(deployHandler({ env: args.env, dryRun: args['dry-run'], target: args.target }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] a config key that differs from the flag const keeps the key in the handler call and the flag name in args',
    code: lines(
      FLAG_IMPORT,
      "const environment = Flag.String('env');",
      "const deploy = Command.make('deploy', { stage: environment }, ({ stage }) => { release(stage); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ stage }: { readonly stage: string }) => { release(stage); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { env: { type: 'string', required: true } }, run: ({ args }) => runMain(deployHandler({ stage: args.env }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] a handler parameter that already has a type keeps it',
    code: lines(
      FLAG_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      "const build = Command.make('build', { verbose }, ({ verbose }: Options) => { compile(verbose); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const buildHandler = ({ verbose }: Options) => { compile(verbose); };',
      "const build = (deps: Deps<ReturnType<typeof buildHandler>>) => defineCommand({ meta: { name: 'build' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(buildHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] a handler given as an identifier is not hoisted and the deps type reads its type',
    code: lines(
      FLAG_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      "const build = Command.make('build', { verbose }, compile);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      "const build = (deps: Deps<ReturnType<typeof compile>>) => defineCommand({ meta: { name: 'build' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(compile({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] a flag written inside the config is converted like a flag const, and a taken handler name gets a number',
    code: lines(
      FLAG_IMPORT,
      'const deployHandler = 1;',
      "const deploy = Command.make('deploy', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = 1;',
      'const deployHandler2 = ({ verbose }: { readonly verbose: boolean }) => { ship(verbose); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler2>>) => defineCommand({ meta: { name: 'deploy' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler2({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-02] description, alias and literal default fields are written in a fixed order and a default drops required',
    code: lines(
      CLI_IMPORT,
      "const token = Flag.String('token');",
      "const note = Flag.String('note').pipe(Flag.withDescription('Free text'), Flag.withAlias('n'), Flag.withDefault('none'));",
      "const color = Flag.withDefault(Flag.Boolean('color'), true);",
      "const mode = Flag.Literals('mode', ['fast', 'safe']).pipe(Flag.withDefault('safe'));",
      "const target = Argument.String('target').pipe(Argument.withDescription('Where to ship'));",
      "const login = Command.make('login', { token, note, color, mode, target }, (config) => { auth(config); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      CLI_IMPORT,
      CITTY_IMPORT,
      "const loginHandler = (config: { readonly token: string; readonly note: string; readonly color: boolean; readonly mode: 'fast' | 'safe'; readonly target: string }) => { auth(config); };",
      "const login = (deps: Deps<ReturnType<typeof loginHandler>>) => defineCommand({ meta: { name: 'login' }, args: { token: { type: 'string', required: true }, note: { type: 'string', default: 'none', description: 'Free text', alias: 'n' }, color: { type: 'boolean', default: true }, mode: { type: 'enum', options: ['fast', 'safe'], default: 'safe' }, target: { type: 'positional', required: true, description: 'Where to ship' } }, run: ({ args }) => runMain(loginHandler({ token: args.token, note: args.note, color: args.color, mode: args.mode, target: args.target }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-02] a data-first alias on a flag gives the alias field',
    code: lines(
      FLAG_IMPORT,
      "const verbose = Flag.withAlias(Flag.Boolean('verbose'), 'v');",
      "const build = Command.make('build', { verbose }, ({ verbose }) => { compile(verbose); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const buildHandler = ({ verbose }: { readonly verbose: boolean }) => { compile(verbose); };',
      "const build = (deps: Deps<ReturnType<typeof buildHandler>>) => defineCommand({ meta: { name: 'build' }, args: { verbose: { type: 'boolean', default: false, alias: 'v' } }, run: ({ args }) => runMain(buildHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-03] a description and an alias given through pipe go to meta in that order',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }) => { ship(dry); }).pipe(Command.withDescription('Ship the build'), Command.withAlias('d'));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: { readonly dry: boolean }) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy', description: 'Ship the build', alias: 'd' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-03] a data-first description and alias go to meta',
    code: lines(
      FLAG_IMPORT,
      "const rollback = Command.withAlias(Command.withDescription(Command.make('rollback', { dry: Flag.Boolean('dry') }, ({ dry }) => { undo(dry); }), 'Undo it'), 'r');",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const rollbackHandler = ({ dry }: { readonly dry: boolean }) => { undo(dry); };',
      "const rollback = (deps: Deps<ReturnType<typeof rollbackHandler>>) => defineCommand({ meta: { name: 'rollback', description: 'Undo it', alias: 'r' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(rollbackHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-04] a root with subcommands takes its deps from its children and keys them by the child name',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }) => { ship(dry); });",
      "const rollback = Command.make('db-migrate', { dry: Flag.Boolean('dry') }, ({ dry }) => { undo(dry); });",
      "const app = Command.make('app').pipe(Command.withSubcommands([deploy, rollback]));",
    ),
    filename: FILENAME,
    errors: [reportAt('autoCliTree', 2, 16)],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: { readonly dry: boolean }) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
      'const rollbackHandler = ({ dry }: { readonly dry: boolean }) => { undo(dry); };',
      "const rollback = (deps: Deps<ReturnType<typeof rollbackHandler>>) => defineCommand({ meta: { name: 'db-migrate' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(rollbackHandler({ dry: args.dry }), { deps }) });",
      "const app = (deps: Parameters<typeof deploy>[0] & Parameters<typeof rollback>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { deploy: deploy(deps), 'db-migrate': rollback(deps) } });",
    ),
  },
  {
    name: '[migrate-cli][MC-04][MCS-162] a parent with its own handler and children keeps the tree',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }) => { ship(dry); });",
      "const app = Command.make('app', { quiet: Flag.Boolean('quiet') }, ({ quiet }) => { greet(quiet); }).pipe(Command.withSubcommands([deploy]));",
    ),
    filename: FILENAME,
    errors: [reportAt('fallbackCliTree', 3, 106, { use: 'Command.withSubcommands' })],
    output: null,
  },
  {
    name: '[migrate-cli][MCS-183] [regression] an ordinary boolean flag named color is rewritten',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, ({ color }) => { paint(color); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = ({ color }: { readonly color: boolean }) => { paint(color); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { color: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ color: args.color }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-04][MCS-185] [regression] the same command name under two parents is rewritten in each list',
    code: lines(
      FLAG_IMPORT,
      "const shipLeft = Command.make('ship', { dry: Flag.Boolean('dry') }, ({ dry }) => { ship(dry); });",
      "const left = Command.make('left').pipe(Command.withSubcommands([shipLeft]));",
      "const shipRight = Command.make('ship', { dry: Flag.Boolean('dry') }, ({ dry }) => { sail(dry); });",
      "const right = Command.make('right').pipe(Command.withSubcommands([shipRight]));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const shipLeftHandler = ({ dry }: { readonly dry: boolean }) => { ship(dry); };',
      "const shipLeft = (deps: Deps<ReturnType<typeof shipLeftHandler>>) => defineCommand({ meta: { name: 'ship' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(shipLeftHandler({ dry: args.dry }), { deps }) });",
      "const left = (deps: Parameters<typeof shipLeft>[0]) => defineCommand({ meta: { name: 'left' }, subCommands: { ship: shipLeft(deps) } });",
      'const shipRightHandler = ({ dry }: { readonly dry: boolean }) => { sail(dry); };',
      "const shipRight = (deps: Deps<ReturnType<typeof shipRightHandler>>) => defineCommand({ meta: { name: 'ship' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(shipRightHandler({ dry: args.dry }), { deps }) });",
      "const right = (deps: Parameters<typeof shipRight>[0]) => defineCommand({ meta: { name: 'right' }, subCommands: { ship: shipRight(deps) } });",
    ),
  },
  {
    name: '[migrate-cli][MC-19] an inline handler with no parameter is called with no object',
    code: lines(FLAG_IMPORT, "const app = Command.make('app', {}, () => { paint(); });"),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => { paint(); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-19] a handler identifier bound to a function with no parameter is called with no object',
    code: lines(
      FLAG_IMPORT,
      'const paint = () => {};',
      "const app = Command.make('app', {}, paint);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const paint = () => {};',
      "const app = (deps: Deps<ReturnType<typeof paint>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(paint(), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-19] [regression] an unbound handler identifier keeps the config object',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, paint);",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      "const app = (deps: Deps<ReturnType<typeof paint>>) => defineCommand({ meta: { name: 'app' }, args: { color: { type: 'boolean', default: false } }, run: ({ args }) => runMain(paint({ color: args.color }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] a quote, a backslash and a line break in a flag and a command description stay escaped, and an alias keeps its quote',
    code: lines(
      FLAG_IMPORT,
      "const note = Flag.String('note').pipe(Flag.withDescription('it\\'s a\\\\b\\nline'), Flag.withAlias('o\\'clock'));",
      "const app = Command.make('app', { note }, ({ note }) => { show(note); }).pipe(Command.withDescription('it\\'s a\\\\b\\nline'), Command.withAlias('o\\'clock'));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = ({ note }: { readonly note: string }) => { show(note); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app', description: 'it\\'s a\\\\b\\nline', alias: 'o\\'clock' }, args: { note: { type: 'string', required: true, description: 'it\\'s a\\\\b\\nline', alias: 'o\\'clock' } }, run: ({ args }) => runMain(appHandler({ note: args.note }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] a quote in a command name and in a flag name stays escaped',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('it\\'s', { note: Flag.String('o\\'clock') }, ({ note }) => { show(note); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = ({ note }: { readonly note: string }) => { show(note); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'it\\'s' }, args: { 'o\\'clock': { type: 'string', required: true } }, run: ({ args }) => runMain(appHandler({ note: args['o\\'clock'] }), { deps }) });",
    ),
  },
  {
    name: "[migrate-cli][MC-15] a config key 'dry-run' is quoted in the type and the handler call",
    code: lines(
      FLAG_IMPORT,
      "const dry = Flag.Boolean('dry');",
      "const app = Command.make('app', { 'dry-run': dry }, ({ 'dry-run': on }) => { ship(on); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      "const appHandler = ({ 'dry-run': on }: { readonly 'dry-run': boolean }) => { ship(on); };",
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ 'dry-run': args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] a bare arrow parameter is parenthesized',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, config => { paint(config.color); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = (config: { readonly color: boolean }) => { paint(config.color); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { color: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ color: args.color }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] an untyped default parameter is typed on the left of the equals',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { v: Flag.Boolean('v') }, ({ v } = { v: false }) => { paint(v); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = ({ v }: { readonly v: boolean } = { v: false }) => { paint(v); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { v: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ v: args.v }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] a typed default parameter stays unchanged',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, (config: Options = NONE) => { paint(config); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = (config: Options = NONE) => { paint(config); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { color: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ color: args.color }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-15] a rest parameter keeps the tree',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, (...config) => { paint(config); });",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: '...config' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-15] a second handler parameter keeps the tree',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, ({ color }, extra) => { paint(color); });",
    ),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'extra' })],
    output: null,
  },
  {
    name: '[migrate-cli][MC-21] a file-level flag is used and deleted when an inner scope binds the same name',
    code: lines(
      FLAG_IMPORT,
      "const verbose = Flag.Boolean('verbose');",
      'function other() {',
      '  const verbose = 1;',
      '}',
      "const app = Command.make('app', { verbose }, ({ verbose }) => { start(verbose); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'function other() {',
      '  const verbose = 1;',
      '}',
      'const appHandler = ({ verbose }: { readonly verbose: boolean }) => { start(verbose); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { verbose: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ verbose: args.verbose }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-07] the citty import goes after the last import declaration and is the only import added',
    code: lines(
      FLAG_IMPORT,
      "import { release } from './release.ts';",
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }) => { release(dry); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      "import { release } from './release.ts';",
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: { readonly dry: boolean }) => { release(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] [regression] a function expression handler is hoisted and typed',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color') }, function ({ color }) { paint(color); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = function ({ color }: { readonly color: boolean }) { paint(color); };',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, args: { color: { type: 'boolean', default: false } }, run: ({ args }) => runMain(appHandler({ color: args.color }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] [regression] a handler type that starts with a union separator stays verbatim',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }: | boolean) => { ship(dry); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: | boolean) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] [regression] an intersection annotation stays verbatim',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }: { readonly dry: boolean } & Extra) => { ship(dry); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: { readonly dry: boolean } & Extra) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] [regression] a handler type that starts with an intersection separator stays verbatim',
    code: lines(
      FLAG_IMPORT,
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }: & Extra) => { ship(dry); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const deployHandler = ({ dry }: & Extra) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] a command with no semicolon keeps the guarded call on the next line',
    code: lines(FLAG_IMPORT, "const app = Command.make('app', {}, () => {})", ';(keep())'),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
      ';(keep())',
    ),
  },
  {
    name: '[migrate-cli][MC-01] a command with no semicolon keeps the guarded element on the next line',
    code: lines(FLAG_IMPORT, "const app = Command.make('app', {}, () => {})", ';[keep]'),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
      ';[keep]',
    ),
  },
  {
    name: '[migrate-cli][MC-01] a command with no semicolon keeps the guarded template on the next line',
    code: lines(FLAG_IMPORT, "const app = Command.make('app', {}, () => {})", ';`keep`'),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
      ';`keep`',
    ),
  },
  {
    name: '[migrate-cli][MC-04] [regression] a child declared after its parent is still rewritten',
    code: lines(
      FLAG_IMPORT,
      "const app = Command.make('app').pipe(Command.withSubcommands([deploy, rollback]));",
      "const deploy = Command.make('deploy', { dry: Flag.Boolean('dry') }, ({ dry }) => { ship(dry); });",
      "const rollback = Command.make('db-migrate', { dry: Flag.Boolean('dry') }, ({ dry }) => { undo(dry); });",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      "const app = (deps: Parameters<typeof deploy>[0] & Parameters<typeof rollback>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { deploy: deploy(deps), 'db-migrate': rollback(deps) } });",
      'const deployHandler = ({ dry }: { readonly dry: boolean }) => { ship(dry); };',
      "const deploy = (deps: Deps<ReturnType<typeof deployHandler>>) => defineCommand({ meta: { name: 'deploy' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(deployHandler({ dry: args.dry }), { deps }) });",
      'const rollbackHandler = ({ dry }: { readonly dry: boolean }) => { undo(dry); };',
      "const rollback = (deps: Deps<ReturnType<typeof rollbackHandler>>) => defineCommand({ meta: { name: 'db-migrate' }, args: { dry: { type: 'boolean', default: false } }, run: ({ args }) => runMain(rollbackHandler({ dry: args.dry }), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] an optional Command make is rewritten',
    code: lines(FLAG_IMPORT, "const app = Command?.make('app', {}, () => {});"),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-01] an optional call of Command make is rewritten',
    code: lines(FLAG_IMPORT, "const app = Command.make?.('app', {}, () => {});"),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const appHandler = () => {};',
      "const app = (deps: Deps<ReturnType<typeof appHandler>>) => defineCommand({ meta: { name: 'app' }, run: () => runMain(appHandler(), { deps }) });",
    ),
  },
  {
    name: '[migrate-cli][MC-23] a child named args is rewritten outside the run parameter',
    code: lines(
      FLAG_IMPORT,
      "const args = Command.make('args', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([args]));",
    ),
    filename: FILENAME,
    errors: [report('autoCliTree')],
    output: lines(
      FLAG_IMPORT,
      CITTY_IMPORT,
      'const argsHandler = () => {};',
      "const args = (deps: Deps<ReturnType<typeof argsHandler>>) => defineCommand({ meta: { name: 'args' }, run: () => runMain(argsHandler(), { deps }) });",
      "const app = (deps: Parameters<typeof args>[0]) => defineCommand({ meta: { name: 'app' }, subCommands: { args: args(deps) } });",
    ),
  },
];

runRuleCases('migrate-cli', migrateCliRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
