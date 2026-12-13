import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const CLI_IMPORT = "import { Argument, Command, Flag } from 'effect/cli';";
const NODE_IMPORT = "import { NodeRuntime, NodeServices } from '@effect/platform-node';";

const lines = (...rows: string[]): string => rows.join('\n');

const LEAF =
  "const deploy = Command.make('deploy', { verbose: Flag.Boolean('verbose') }, ({ verbose }) => { ship(verbose); });";

const unsupported = (name: string, use: string, code: string): InvalidCase => ({
  name,
  code,
  filename: FILENAME,
  errors: [report('fallbackCliTree', { use })],
  output: null,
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
    '[migrate-cli][MC-09] a second run site stays and the report sits on its run call',
    'Command.run',
    lines(
      NODE_IMPORT,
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
    '[migrate-cli][MC-09] two provided values that are not platform layers stay',
    'Effect.provide',
    lines(
      NODE_IMPORT,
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
];

runRuleCases('migrate-cli', migrateCliRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
