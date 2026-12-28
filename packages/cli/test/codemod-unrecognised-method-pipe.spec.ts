import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const FILE = 'src/pipes.ts';
const EFFECT_TYPES = [
  "declare module 'effect' {",
  '  export const Duration: { readonly toMillis: (self: never) => number };',
  '  export const Effect: {',
  '    readonly map: (f: (value: number) => number) => (self: never) => number;',
  '  };',
  '}',
  "declare module 'effect/Effect' {",
  '  export const ignore: (self: never) => void;',
  '}',
  'declare const Effect: {',
  '  readonly ignore: (self: never) => void;',
  '  readonly map: (f: (value: number) => number) => (self: never) => number;',
  '};',
  '',
].join('\n');

const sourceOf = (imports: readonly string[], steps: string): string =>
  [
    ...imports,
    'interface Job {',
    '  readonly pipe: (...steps: readonly ((self: never) => unknown)[]) => unknown;',
    '}',
    'declare const job: Job;',
    'export const step = (value: number): number => value + 1;',
    `export const piped = job.pipe(${steps});`,
    '',
  ].join('\n');

async function migrate(source: string) {
  const dir = await makeProject({
    [FILE]: source,
    'src/effect.d.ts': EFFECT_TYPES,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  const { errors, residual } = await valueOfOp(runCodemod(options, realPorts));
  const text = await readFileText(dir, FILE);
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  const second = await valueOfOp(runCodemod(options, realPorts));
  return {
    errors,
    text,
    tsc: checked.stdout + checked.stderr,
    sites: residual.map((site) => `${site.rule}/${site.messageID} ${site.key ?? ''}`),
    changedAgain: second.changedFiles,
  };
}

const reportedOnly = (text: string, sites: readonly string[]) => ({
  errors: [],
  text,
  tsc: '',
  sites,
  changedAgain: [],
});

const DURATION = "import { Duration } from 'effect';";

describe('full codemod over a method pipe that migrate-pipe does not recognise', () => {
  it(
    '[UMP-01] a member of another module is listed and the text stays',
    async () => {
      const source = sourceOf([DURATION], 'Duration.toMillis');
      expect(await migrate(source)).toStrictEqual(
        reportedOnly(source, ['migrate-imports/fallbackBareMember Duration.toMillis']),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UMP-02] [regression] a recognised pipe lists the member once, from migrate-pipe',
    async () => {
      const imports = ["import { Duration, Effect } from 'effect';"];
      const source = sourceOf(imports, 'Effect.map(step), Duration.toMillis');
      expect(await migrate(source)).toStrictEqual(
        reportedOnly(source, ['migrate-pipe/manualPipeArg Duration.toMillis']),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UMP-03] a named import is listed and the text stays',
    async () => {
      const source = sourceOf(["import { ignore } from 'effect/Effect';"], 'ignore');
      expect(await migrate(source)).toStrictEqual(
        reportedOnly(source, ['migrate-imports/fallbackBareMember Effect.ignore']),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UMP-04] an Effect with no import does not hide the member',
    async () => {
      const mixed = sourceOf([DURATION], 'Effect.map(step), Duration.toMillis');
      expect(await migrate(mixed)).toStrictEqual(
        reportedOnly(mixed, ['migrate-imports/fallbackBareMember Duration.toMillis']),
      );
      const alone = sourceOf([], 'Effect.ignore');
      expect(await migrate(alone)).toStrictEqual(
        reportedOnly(alone, ['migrate-imports/fallbackBareMember Effect.ignore']),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
