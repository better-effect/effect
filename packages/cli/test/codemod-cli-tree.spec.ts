import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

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
});
