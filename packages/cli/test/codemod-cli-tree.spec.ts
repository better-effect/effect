import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const lines = (...rows: string[]): string => rows.join('\n');

afterAll(cleanupProjects);

const CORE_IMPORT = /import (?:type )?\{([^}]*)\} from '@better-effect\/core';/g;

const SAMPLE = [
  "import { NodeRuntime, NodeServices } from '@effect/platform-node';",
  "import { Effect } from 'effect';",
  "import { Argument, Command, Flag } from 'effect/unstable/cli';",
  '',
  'declare const release: (env: string, dryRun: boolean, target: string) => Effect.Effect<void>;',
  '',
  "const env = Flag.Literals('env', ['staging', 'prod']);",
  "const dryRun = Flag.Boolean('dry-run');",
  "const target = Argument.String('target');",
  '',
  "const deploy = Command.make('deploy', { env, dryRun, target }, ({ env, dryRun, target }) =>",
  '  Effect.gen(function* () {',
  '    yield* release(env, dryRun, target);',
  '  }),',
  ").pipe(Command.withDescription('Ship the build'));",
  '',
  "const app = Command.make('app').pipe(Command.withSubcommands([deploy]));",
  '',
  "Command.run(app, { version: '1.0.0' }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);",
  '',
].join('\n');

function coreNames(text: string): readonly string[] {
  return [...text.matchAll(CORE_IMPORT)].flatMap((found) =>
    (found[1] ?? '').split(',').map((name) => name.replace(/^\s*type\s+/, '').trim()),
  );
}

async function migrate(): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ 'src/main.ts': SAMPLE });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/main.ts'], plugin };
  const one = await valueOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/main.ts');
  const two = await valueOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/main.ts') };
}

const CITTY_PACKAGE = lines(
  '{',
  '  "name": "citty",',
  '  "version": "0.2.2",',
  '  "type": "module",',
  '  "exports": { ".": { "types": "./index.d.ts", "import": "./index.js" } }',
  '}',
  '',
);

const CITTY_RUNTIME = lines(
  'export function defineCommand(definition) {',
  '  return definition;',
  '}',
  'export function runMain() {',
  '  return Promise.resolve();',
  '}',
  '',
);

const CITTY_TYPES = lines(
  'interface Meta {',
  '  readonly name: string;',
  '  readonly description?: string;',
  '  readonly alias?: string;',
  '  readonly version?: string;',
  '}',
  '',
  'interface EnumArg {',
  "  readonly type: 'enum';",
  '  readonly options: readonly string[];',
  '  readonly description?: string;',
  '  readonly alias?: string;',
  '  readonly default?: string;',
  '  readonly required?: boolean;',
  '}',
  '',
  'interface FieldArg {',
  "  readonly type: 'string' | 'boolean' | 'positional';",
  '  readonly description?: string;',
  '  readonly alias?: string;',
  '  readonly default?: string | boolean;',
  '  readonly required?: boolean;',
  '}',
  '',
  'type Arg = EnumArg | FieldArg;',
  '',
  "type ValueOf<A> = A extends { readonly type: 'enum'; readonly options: readonly (infer V)[] }",
  '  ? V',
  "  : A extends { readonly type: 'boolean' }",
  '    ? boolean',
  '    : string;',
  '',
  'interface CommandDef<A extends Readonly<Record<string, Arg>>> {',
  '  readonly meta: Meta;',
  '  readonly args?: A;',
  '  readonly subCommands?: Readonly<Record<string, Command>>;',
  '  readonly run?: (context: {',
  '    readonly args: { readonly [K in keyof A]: ValueOf<A[K]> };',
  '  }) => unknown;',
  '}',
  '',
  'export interface Command {',
  '  readonly meta: Meta;',
  '}',
  '',
  'export function defineCommand(definition: CommandDef<Readonly<Record<string, never>>>): Command;',
  'export function defineCommand<const A extends Readonly<Record<string, Arg>>>(',
  '  definition: CommandDef<A>,',
  '): Command;',
  '',
  'export function runMain(command: Command): Promise<void>;',
  '',
);

const RELEASE = lines(
  "import { op } from '@better-effect/core';",
  '',
  "export const publish = (...args: readonly unknown[]) => op('publish')(async () => args.length);",
  '',
);

const MAIN = lines(
  "import { NodeRuntime } from '@effect/platform-node';",
  "import { Argument, Command, Flag } from 'effect/unstable/cli';",
  "import { publish } from './release.ts';",
  '',
  'interface Options {',
  '  readonly note: string;',
  '  readonly color: boolean;',
  '}',
  'declare const NONE: Options;',
  'declare const VERSION: string;',
  '',
  "const note = Flag.String('note').pipe(",
  "  Flag.withDescription('Free text'),",
  "  Flag.withAlias('n'),",
  "  Flag.withDefault('none'),",
  ');',
  "const color = Flag.withDefault(Flag.Boolean('color'), true);",
  "const ship = Command.make('ship', { note, color }, (config: Options = NONE) =>",
  '  publish(config),',
  ").pipe(Command.withDescription('Publish'));",
  '',
  "const env = Flag.Literals('env', ['staging', 'prod']).pipe(Flag.withDefault('staging'));",
  "const target = Argument.String('target').pipe(Argument.withDescription('Where'));",
  'const deploy = Command.make(',
  "  'deploy',",
  '  { env, target },',
  "  ({ env, target } = { env: 'staging', target: 'app' }) => publish(env, target),",
  ');',
  '',
  "const app = Command.make('app').pipe(Command.withSubcommands([deploy, ship]));",
  '',
  'Command.run(app, { version: VERSION }).pipe(NodeRuntime.runMain);',
  '',
);

const CAPTURE = lines(
  "import { NodeRuntime } from '@effect/platform-node';",
  "import { Command } from 'effect/unstable/cli';",
  '',
  "const app = Command.make('app', {}, () => {});",
  '',
  'Command.run(app, { version: deps.version }).pipe(NodeRuntime.runMain);',
  '',
);

interface CheckedTree {
  readonly first: string;
  readonly release: string;
  readonly errors: readonly unknown[];
  readonly tsc: { readonly code: number; readonly output: string };
}

function childText(source: string): string {
  const at = source.indexOf('const app =');
  return at < 0 ? '' : source.slice(0, at);
}

function parentText(source: string): string {
  const at = source.indexOf('const app =');
  return at < 0 ? source : source.slice(at);
}

async function migrateTree(): Promise<CheckedTree> {
  const dir = await makeProject({
    'package.json': '{ "type": "module" }\n',
    'node_modules/citty/package.json': CITTY_PACKAGE,
    'node_modules/citty/index.d.ts': CITTY_TYPES,
    'node_modules/citty/index.js': CITTY_RUNTIME,
    'src/release.ts': RELEASE,
    'src/main.ts': MAIN,
  });
  await linkWorkspace(dir, ['core']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/main.ts'], plugin };
  const one = await valueOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/main.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return {
    first,
    release: await readFileText(dir, 'src/release.ts'),
    errors: one.errors,
    tsc: { code: checked.code, output: checked.stdout + checked.stderr },
  };
}

async function migrateCapture(): Promise<{
  readonly first: string;
  readonly errors: readonly unknown[];
}> {
  const dir = await makeProject({ 'src/main.ts': CAPTURE });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/main.ts'], plugin };
  const one = await valueOfOp(runCodemod(options, realPorts));
  return { first: await readFileText(dir, 'src/main.ts'), errors: one.errors };
}

describe('codemod over a single-file Effect command tree', () => {
  it(
    '[migrate-cli][MC-11] the tree becomes citty commands that import their helpers from core (valid)',
    async () => {
      const { first } = await migrate();
      expect(first).toContain("import { defineCommand, runMain as runCli } from 'citty';");
      expect(first).toContain('await runCli(app({}));');
      expect(coreNames(first)).toStrictEqual(expect.arrayContaining(['op', 'runMain', 'Deps']));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[migrate-cli][MC-352-1] [regression] no Effect command or platform-node import is left (invalid input made clean)',
    async () => {
      const { first } = await migrate();
      expect(first).not.toContain('effect/cli');
      expect(first).not.toContain('effect/unstable/cli');
      expect(first).not.toContain('@effect/platform-node');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[migrate-cli][MC-352-2] [regression] a second run changes nothing (exceptional)',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[migrate-cli][MC-22] a handlerless parent of two leaves type-checks before repair',
    async () => {
      const { first, release, errors, tsc } = await migrateTree();
      expect(errors).toStrictEqual([]);
      expect(release).toBe(RELEASE);
      expect((childText(first).match(/run:/g) ?? []).length).toBe(2);
      expect(parentText(first)).not.toContain('run:');
      expect(parentText(first)).toContain('deploy(deps)');
      expect(parentText(first)).toContain('ship(deps)');
      expect(tsc.output).toBe('');
      expect(tsc.code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[migrate-cli][MCS-173] a version that captures deps.version keeps the original command and run site',
    async () => {
      const { first, errors } = await migrateCapture();
      expect(errors).toStrictEqual([]);
      expect(first).toContain("const app = Command.make('app', {}, () => {});");
      expect(first).toContain(
        'Command.run(app, { version: deps.version }).pipe(NodeRuntime.runMain);',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
