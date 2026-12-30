import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const COMMAND_IMPORT = "import { Command } from 'effect/cli';";
const FLAG_IMPORT = "import { Command, Flag } from 'effect/cli';";
const ARGUMENT_IMPORT = "import { Argument, Command } from 'effect/cli';";
const NODE_IMPORT = "import { NodeRuntime } from '@effect/platform-node';";

const lines = (...rows: string[]): string => rows.join('\n');

const ship = (name: string, literal: string): string =>
  `const ${name} = Command.make(${literal}, {}, () => {});`;

function parent(list: string): string {
  return `const app = Command.make('app').pipe(Command.withSubcommands(${list}));`;
}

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

const invalid: readonly InvalidCase[] = [
  unsupported(
    '[migrate-cli][MCS-175] two children decoded as ship are rejected on the second reference',
    'b',
    lines(COMMAND_IMPORT, ship('a', "'ship'"), ship('b', "'ship'"), parent('[a, b]')),
  ),
  unsupported(
    '[migrate-cli][MCS-176] the same child listed twice is rejected on the second reference',
    'a',
    lines(COMMAND_IMPORT, ship('a', "'ship'"), parent('[a, a]')),
    3,
    66,
  ),
  unsupported(
    '[migrate-cli][MCS-177] a hex escape that decodes to an earlier child name is rejected',
    'b',
    lines(COMMAND_IMPORT, ship('a', "'ship'"), ship('b', "'sh\\x69p'"), parent('[a, b]')),
  ),
  unsupported(
    '[migrate-cli][MCS-178] a child named __proto__ is rejected before emission',
    'bad',
    lines(COMMAND_IMPORT, ship('bad', "'__proto__'"), parent('[bad]')),
  ),
  unsupported(
    '[migrate-cli][MCS-179] a flag named __proto__ is rejected before emission',
    'Flag.Boolean',
    lines(
      FLAG_IMPORT,
      "const bad = Flag.Boolean('__proto__');",
      "const app = Command.make('app', { bad }, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MCS-180] a positional named __proto__ is rejected before emission',
    'Argument.String',
    lines(
      ARGUMENT_IMPORT,
      "const bad = Argument.String('__proto__');",
      "const app = Command.make('app', { bad }, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MCS-181] a config key __proto__ is rejected before emission',
    "'__proto__'",
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color');",
      "const app = Command.make('app', { ['__proto__']: color }, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MCS-182] a boolean flag whose name starts with no- is rejected',
    'Flag.Boolean',
    lines(
      FLAG_IMPORT,
      "const hidden = Flag.Boolean('no-color');",
      "const app = Command.make('app', { hidden }, () => {});",
    ),
  ),
  unsupported(
    '[migrate-cli][MCS-184] a data-first parent with its own handler and children keeps the tree',
    'Command.withSubcommands',
    lines(
      COMMAND_IMPORT,
      ship('child', "'child'"),
      "const mid = Command.withSubcommands(Command.make('mid', {}, () => {}), [child]);",
      parent('[mid]'),
    ),
    3,
    13,
  ),
  unsupported(
    '[migrate-cli][MCS-189] a data-first list that repeats a child is rejected on that reference',
    'a',
    lines(
      COMMAND_IMPORT,
      ship('a', "'ship'"),
      "const app = Command.withSubcommands(Command.make('app'), [a, a]);",
    ),
    3,
    62,
  ),
  unsupported(
    '[migrate-cli][MCS-190] a sparse child list is rejected on the array',
    '[a,,b]',
    lines(COMMAND_IMPORT, ship('a', "'ship'"), ship('b', "'dock'"), parent('[a,,b]')),
  ),
  unsupported(
    '[migrate-cli][MCS-191] a spread child is rejected on the spread',
    '...children',
    lines(COMMAND_IMPORT, ship('a', "'ship'"), parent('[...children]')),
  ),
  unsupported(
    '[migrate-cli][MC-20] a number default on a string flag keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const token = Flag.String('token').pipe(Flag.withDefault(1));",
      "const app = Command.make('app', { token }, ({ token }) => { show(token); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-20] a string default on a boolean flag keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withDefault(Flag.Boolean('color'), 'yes');",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-20] a literal default outside the listed values keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const mode = Flag.Literals('mode', ['fast', 'safe']).pipe(Flag.withDefault('slow'));",
      "const app = Command.make('app', { mode }, ({ mode }) => { pick(mode); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-20] a default that is a call keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const token = Flag.String('token').pipe(Flag.withDefault(readToken()));",
      "const app = Command.make('app', { token }, ({ token }) => { show(token); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-20] a number default on a positional keeps the tree',
    'Argument.withDefault',
    lines(
      ARGUMENT_IMPORT,
      "const target = Argument.String('target').pipe(Argument.withDefault(1));",
      "const app = Command.make('app', { target }, ({ target }) => { open(target); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] an empty command name keeps the tree',
    "''",
    lines(COMMAND_IMPORT, "const app = Command.make('', {}, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-24] an empty flag name keeps the tree',
    "''",
    lines(
      FLAG_IMPORT,
      "const token = Flag.String('');",
      "const app = Command.make('app', { token }, ({ token }) => { show(token); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] an extra flag argument keeps the tree',
    'extra',
    lines(
      FLAG_IMPORT,
      "const token = Flag.String('token', extra);",
      "const app = Command.make('app', { token }, ({ token }) => { show(token); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] a sparse literal list keeps the tree',
    "['fast',,'safe']",
    lines(
      FLAG_IMPORT,
      "const mode = Flag.Literals('mode', ['fast',,'safe']);",
      "const app = Command.make('app', { mode }, ({ mode }) => { pick(mode); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] an empty subcommand list keeps the tree',
    '[]',
    lines(COMMAND_IMPORT, "const app = Command.make('app').pipe(Command.withSubcommands([]));"),
  ),
  unsupported(
    '[migrate-cli][MC-24] a missing version option keeps the tree',
    'Command.run',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'Command.run(app).pipe(NodeRuntime.runMain);',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] a repeated version option keeps the tree',
    "version: '2.0.0'",
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run(app, { version: '1.0.0', version: '2.0.0' }).pipe(NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] a numeric version option keeps the tree',
    'version: 1',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'Command.run(app, { version: 1 }).pipe(NodeRuntime.runMain);',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-24] [regression] a missing flag argument keeps the tree',
    'Flag.String',
    lines(
      FLAG_IMPORT,
      'const token = Flag.String();',
      "const app = Command.make('app', { token }, ({ token }) => { show(token); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] a type assertion on the config keeps the tree',
    '{} as Options',
    lines(COMMAND_IMPORT, "const app = Command.make('app', {} as Options, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a satisfies check on the config keeps the tree',
    '{} satisfies Options',
    lines(COMMAND_IMPORT, "const app = Command.make('app', {} satisfies Options, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a non-null config keeps the tree',
    'config!',
    lines(COMMAND_IMPORT, "const app = Command.make('app', config!, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a call around Command.make keeps the tree',
    "wrap(Command.make('app', {}, () => {}))",
    lines(COMMAND_IMPORT, "const app = wrap(Command.make('app', {}, () => {}));"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a function in the command pipe keeps the tree',
    'keep',
    lines(COMMAND_IMPORT, "const app = Command.make('app', {}, () => {}).pipe(keep);"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a function in the run pipe keeps the tree',
    'keep',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run(app, { version: '1.0.0' }).pipe(keep, NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] options of runMain keep the tree',
    '{ renderErrors: true }',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "NodeRuntime.runMain(Command.run(app, { version: '1.0.0' }), { renderErrors: true });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] a run option other than version keeps the tree',
    "name: 'ship'",
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run(app, { version: '1.0.0', name: 'ship' }).pipe(NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] a description applied twice in a pipe keeps the tree',
    'Flag.withDescription',
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color').pipe(Flag.withDescription('a'), Flag.withDescription('b'));",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    69,
  ),
  unsupported(
    '[migrate-cli][MC-18] a description applied twice data-first keeps the tree',
    'Flag.withDescription',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withDescription(Flag.withDescription(Flag.Boolean('color'), 'a'), 'b');",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] a description applied in a pipe and then data-first keeps the tree',
    'Flag.withDescription',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withDescription(Flag.Boolean('color').pipe(Flag.withDescription('a')), 'b');",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-23] a version that reads deps.version keeps the tree',
    'deps.version',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'Command.run(app, { version: deps.version }).pipe(NodeRuntime.runMain);',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-23] a version that reads a free deps keeps the tree',
    'deps',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'Command.run(app, { version: deps }).pipe(NodeRuntime.runMain);',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-23] a version that reads a block binding keeps the tree',
    'tag',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      '{',
      "  const tag = '1';",
      '  Command.run(app, { version: tag }).pipe(NodeRuntime.runMain);',
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-23] a version that reads a block binding inside a call keeps the tree',
    'format(tag)',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      '{',
      "  const tag = '1';",
      '  Command.run(app, { version: format(tag) }).pipe(NodeRuntime.runMain);',
      '}',
    ),
  ),
  unsupported(
    '[migrate-cli][MC-23] a handler named args keeps the tree',
    'args',
    lines(
      FLAG_IMPORT,
      'const args = ({ color }) => { paint(color); };',
      "const app = Command.make('app', { color: Flag.Boolean('color') }, args);",
    ),
    3,
    67,
  ),
  unsupported(
    '[migrate-cli][MC-23] a handler named deps keeps the tree',
    'deps',
    lines(
      FLAG_IMPORT,
      'const deps = ({ color }) => { paint(color); };',
      "const app = Command.make('app', { color: Flag.Boolean('color') }, deps);",
    ),
    3,
    67,
  ),
  unsupported(
    '[migrate-cli][MC-23] a child referenced as deps keeps the tree',
    'deps',
    lines(
      COMMAND_IMPORT,
      "const deps = Command.make('deps', {}, () => {});",
      "const app = Command.make('app').pipe(Command.withSubcommands([deps]));",
    ),
    3,
    63,
  ),
  unsupported(
    '[migrate-cli][MC-18] a non-null handler keeps the tree',
    'paint!',
    lines(COMMAND_IMPORT, "const app = Command.make('app', {}, paint!);"),
  ),
  unsupported(
    '[migrate-cli][MC-18] an optional handler call keeps the tree',
    'paint?.()',
    lines(COMMAND_IMPORT, "const app = Command.make('app', {}, paint?.());"),
  ),
  unsupported(
    '[migrate-cli][MC-18] an optional config keeps the tree',
    'config?.flags',
    lines(COMMAND_IMPORT, "const app = Command.make('app', config?.flags, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-18] an optional flag pipe keeps the tree',
    "Flag.Boolean('color')?.pipe(Flag.withDescription('paint'))",
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color')?.pipe(Flag.withDescription('paint'));",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] an optional provide keeps the tree',
    'Effect?.provide(AppLayer)',
    lines(
      NODE_IMPORT,
      "import { Effect } from 'effect';",
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run(app, { version: '1.0.0' }).pipe(Effect?.provide(AppLayer), NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] an optional run keeps the tree',
    "Command.run?.(app, { version: '1.0.0' })",
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run?.(app, { version: '1.0.0' }).pipe(NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-18] a description applied twice on a command keeps the tree',
    'Command.withDescription',
    lines(
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {}).pipe(Command.withDescription('a'), Command.withDescription('b'));",
    ),
    2,
    82,
  ),
  unsupported(
    '[migrate-cli][MC-18] an alias applied twice in a pipe keeps the tree',
    'Flag.withAlias',
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color').pipe(Flag.withAlias('a'), Flag.withAlias('b'));",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    63,
  ),
  unsupported(
    '[migrate-cli][MC-18] a default applied twice in a pipe keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color').pipe(Flag.withDefault(false), Flag.withDefault(true));",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    67,
  ),
  unsupported(
    '[migrate-cli][MC-18] an alias applied twice data-first keeps the tree',
    'Flag.withAlias',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withAlias(Flag.withAlias(Flag.Boolean('color'), 'a'), 'b');",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] an alias applied in a pipe and then data-first keeps the tree',
    'Flag.withAlias',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withAlias(Flag.Boolean('color').pipe(Flag.withAlias('a')), 'b');",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] a default applied twice data-first keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withDefault(Flag.withDefault(Flag.Boolean('color'), false), true);",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] a default applied in a pipe and then data-first keeps the tree',
    'Flag.withDefault',
    lines(
      FLAG_IMPORT,
      "const color = Flag.withDefault(Flag.Boolean('color').pipe(Flag.withDefault(false)), true);",
      "const app = Command.make('app', { color }, ({ color }) => { paint(color); });",
    ),
    2,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] a command description applied twice data-first keeps the tree',
    'Command.withDescription',
    lines(
      COMMAND_IMPORT,
      "const app = Command.withDescription(Command.withDescription(Command.make('app', {}, () => {}), 'a'), 'b');",
    ),
    2,
    13,
  ),
  unsupported(
    '[migrate-cli][MC-18] a command description applied in a pipe and then data-first keeps the tree',
    'Command.withDescription',
    lines(
      COMMAND_IMPORT,
      "const app = Command.withDescription(Command.make('app', {}, () => {}).pipe(Command.withDescription('a')), 'b');",
    ),
    2,
    13,
  ),
  unsupported(
    '[migrate-cli][MC-18] a command alias applied twice in a pipe keeps the tree',
    'Command.withAlias',
    lines(
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {}).pipe(Command.withAlias('a'), Command.withAlias('b'));",
    ),
    2,
    76,
  ),
  unsupported(
    '[migrate-cli][MC-18] a command alias applied twice data-first keeps the tree',
    'Command.withAlias',
    lines(
      COMMAND_IMPORT,
      "const app = Command.withAlias(Command.withAlias(Command.make('app', {}, () => {}), 'a'), 'b');",
    ),
    2,
    13,
  ),
  unsupported(
    '[migrate-cli][MC-18] a command alias applied in a pipe and then data-first keeps the tree',
    'Command.withAlias',
    lines(
      COMMAND_IMPORT,
      "const app = Command.withAlias(Command.make('app', {}, () => {}).pipe(Command.withAlias('a')), 'b');",
    ),
    2,
    13,
  ),
  unsupported(
    '[migrate-cli][MC-18] two flags with one decoded name keep the tree',
    'Flag.Boolean',
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color');",
      "const again = Flag.Boolean('color');",
      "const app = Command.make('app', { color, again }, ({ color, again }) => { paint(color, again); });",
    ),
    3,
    15,
  ),
  unsupported(
    '[migrate-cli][MC-18] two inline flags with one decoded name keep the tree',
    'Flag.Boolean',
    lines(
      FLAG_IMPORT,
      "const app = Command.make('app', { color: Flag.Boolean('color'), again: Flag.Boolean('color') }, ({ color, again }) => { paint(color, again); });",
    ),
    2,
    72,
  ),
  unsupported(
    '[migrate-cli][MC-09] a spread config keeps the tree',
    '...shared',
    lines(COMMAND_IMPORT, "const app = Command.make('app', { ...shared }, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-09] a config value that is not a flag keeps the tree',
    'other',
    lines(COMMAND_IMPORT, "const app = Command.make('app', { extra: other }, () => {});"),
  ),
  unsupported(
    '[migrate-cli][MC-18] a spread in the run options keeps the tree',
    '...extra',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      "Command.run(app, { version: '1.0.0', ...extra }).pipe(NodeRuntime.runMain);",
    ),
  ),
  unsupported(
    '[migrate-cli][MC-23] a version that contains await keeps the tree',
    'await readVersion()',
    lines(
      NODE_IMPORT,
      COMMAND_IMPORT,
      "const app = Command.make('app', {}, () => {});",
      'Command.run(app, { version: await readVersion() }).pipe(NodeRuntime.runMain);',
    ),
    4,
    29,
  ),
  unsupported(
    '[migrate-cli][MC-24] an empty literal list on a flag keeps the tree',
    '[]',
    lines(
      FLAG_IMPORT,
      "const mode = Flag.Literals('m', []);",
      "const app = Command.make('app', { mode }, ({ mode }) => { pick(mode); });",
    ),
    2,
    33,
  ),
  unsupported(
    '[migrate-cli][MC-17] a command declared with var keeps the tree',
    'Command.make',
    lines(COMMAND_IMPORT, "var app = Command.make('app', {}, () => {});"),
    2,
    11,
  ),
  unsupported(
    '[migrate-cli][MC-18][MCS-174] a repeated wrapper beside a second failure reports only the first in source order',
    'Flag.withAlias',
    lines(
      FLAG_IMPORT,
      "const color = Flag.Boolean('color').pipe(Flag.withAlias('a'), Flag.withAlias('b'));",
      "const app = Command.make('app', { color }, paint!);",
    ),
    2,
    63,
  ),
];

runRuleCases(
  'migrate-cli',
  migrateCliRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
