/*
Feature: generate stage (modules that migrated code imports but the project does not have yet)
  As a developer whose Effect code was rewritten by the codemod
  I want the helper and airlock modules the new code imports to be written from our templates
  So that the migrated project compiles without hand-written glue and my own files are never overwritten

  Background:
    Given a project in a temp directory
    And templates for airlocks/unknown.ts, src/migrated/flip.ts, src/migrated/duration.ts, src/migrated/log.ts , airlocks/lambda.ts and airlocks/main.ts

  Scenario: an import of a generated module with no file writes it from the template
    Given src/a.ts imports ./migrated/flip.ts and that file does not exist
    When generateModules runs on the migrated files
    Then src/migrated/flip.ts is written with the template text
    And the result lists it as written

  Scenario: imports are resolved relative to each importing file and any extension style
    Given a nested file imports ../migrated/duration.js and ../../airlocks/unknown.ts
    When generateModules runs
    Then src/migrated/duration.ts and airlocks/unknown.ts are written once each

  Scenario: a module that is already present is not overwritten
    Given src/migrated/flip.ts exists with the user's own text
    When generateModules runs
    Then the file keeps the user's text and the result lists it as present

  Scenario: an import that is not a generated module is ignored
    Given a file imports ./migrated/other.ts
    When generateModules runs
    Then nothing is written and the result is empty

  Scenario: every template type-checks against the workspace packages
    Given all templates written into a strict fixture project that resolves the better-effect packages
    When tsc --noEmit runs
    Then it exits with code 0 and prints nothing

  Scenario: UnknownFailure keeps the cause
    Given a value thrown by a library
    When it is wrapped in UnknownFailure
    Then the failure is an Error tagged UnknownFailure and its cause is the same value
    And the module exports an explicit union type that names UnknownFailure (CK-06)

  Scenario: flip swaps the failure and the success
    Given an op that fails and an op that succeeds
    When each is wrapped in flip and run
    Then the failing op succeeds with its failure value and the succeeding op fails with its value

  Scenario: parseDurationMs reads duration text
    Given "1 minute 30 seconds", "250 millis" and "Infinity"
    Then the results are 90000, 250 and Infinity
    And text outside the grammar throws

  Scenario: the console logger writes console calls and merges attributes
    Given consoleLogger with attributes and a child logger with more attributes
    When info, warn, error and debug are called with a message and fields
    Then the matching console method receives the message and the merged attributes and fields

  Scenario: the Lambda recipe answers with 200 and the body of an ok result
    Given lambdaHandler over a wired app and a handler op that succeeds with a string
    When the handler is invoked
    Then the response has status 200 and that string as body

  Scenario: the Lambda recipe maps a typed failure to an error response
    Given a handler op that fails with a tagged failure
    When the handler is invoked
    Then the response has an error status and its body names the tag

  Scenario: the Lambda recipe rethrows a defect so the platform logs it
    Given a handler op that throws
    When the handler is invoked
    Then the invocation rejects with the original error

  Scenario: the Lambda recipe gives up after abandonAfter when the op ignores the abort
    Given a handler op that never settles and a remaining time of 60 ms with abandonAfter of 50 ms
    When the handler is invoked
    Then the invocation rejects instead of hanging
    And omitting abandonAfter is a compile error (require-abandon-after)

  Scenario: the process-main recipe is a template and type-checks with the others
    Given airlocks/main.ts among the templates written into the fixture project
    When tsc --noEmit runs
    Then it exits with code 0 and prints nothing

  Scenario: import style kit changes the specifiers inside templates
    Given each template rendered with importStyle kit and with importStyle packages
    Then kit text imports only from @better-effect/kit and packages text never does

  Scenario: the import extension option changes relative specifiers
    Given each template rendered with extension ".js" and with ""
    Then no relative specifier ends with .ts, and with "" none ends with an extension

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { GeneratedModuleId } from '../src/types.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const IDS = Object.keys(TEMPLATES) as GeneratedModuleId[];
const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const PROBE = String.raw`
import { op, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { NamedError } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import { UnknownFailure } from './airlocks/unknown.ts';
import { lambdaHandler } from './airlocks/lambda.ts';
import { runMain } from './airlocks/main.ts';
import { flip } from './src/migrated/flip.ts';
import { parseDurationMs } from './src/migrated/duration.ts';
import { consoleLogger } from './src/migrated/log.ts';

declare const process: { readonly stdout: { write(text: string): void }; exit(code: number): never };
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const brief = (o: Result<unknown, unknown>): unknown => (o.kind === 'ok' ? { kind: o.kind, value: o.value } : o.kind === 'failure' ? { kind: o.kind, error: o.error } : { kind: o.kind });

const thrown = new Error('socket hang up');
const unknown = new UnknownFailure({ cause: thrown });

const failing = op<{ errors: string }>('failing')(async ({ fail }) => fail('boom'));
const succeeding = op('succeeding')(async () => 7);
const flippedFailing = brief(await run(flip(failing)));
const flippedOk = brief(await run(flip(succeeding)));

const durations: unknown[] = [];
for (const text of ['1 minute 30 seconds', '250 millis', 'Infinity']) { const v = parseDurationMs(text); durations.push(Number.isFinite(v) ? v : String(v)); }
let durationThrows = false;
try { parseDurationMs('soon'); } catch { durationThrows = true; }

const calls: unknown[][] = [];
for (const level of ['debug', 'info', 'warn', 'error'] as const) {
  console[level] = (...args: unknown[]): void => { calls.push([level, ...args]); };
}
const log = consoleLogger({ service: 'router' });
log.info('hello', { id: 1 });
log.child({ request: 'r1' }).warn('careful');
log.error('bad');
log.debug('trace', { n: 2 });

class Busy extends NamedError('Busy')<{ retryAfter: number }> {}
const app = wire({ greeting: () => 'hello' });
const context = (ms: number) => ({ getRemainingTimeInMillis: (): number => ms });
const event = { body: 'world' };
const okHandler = lambdaHandler({ app, abandonAfter: 50, handle: (e: { body: string }) => op<{ deps: { greeting: string } }>('okHandler')(async ({ deps }) => deps.greeting + ' ' + e.body) });
const failHandler = lambdaHandler({ app, abandonAfter: 50, handle: (_e: { body: string }) => op<{ errors: Busy }>('failHandler')(async ({ fail }) => fail(new Busy({ retryAfter: 3 }))) });
const defectHandler = lambdaHandler({ app, abandonAfter: 50, handle: (_e: { body: string }) => op('defectHandler')(async (): Promise<string> => { throw new Error('kaput'); }) });
const hangHandler = lambdaHandler({ app, abandonAfter: 50, handle: (_e: { body: string }) => op('hangHandler')(async (): Promise<string> => new Promise<string>(() => {})) });
// @ts-expect-error abandonAfter is required
lambdaHandler({ app, handle: (_e: { body: string }) => op('abandonCheck')(async () => 'x') });

const settled = async (promise: Promise<unknown>): Promise<unknown> => promise.then((value) => ({ resolved: value }), (error: unknown) => ({ rejected: error instanceof Error ? error.message : String(error) }));
const lambda = {
  ok: await settled(okHandler(event, context(1000))),
  failure: await settled(failHandler(event, context(1000))),
  defect: await settled(defectHandler(event, context(1000))),
  hang: await Promise.race([settled(hangHandler(event, context(60))), sleep(3000).then(() => 'stuck')]),
};

void runMain;

process.stdout.write(JSON.stringify({
  unknown: { tag: unknown.name, isError: unknown instanceof Error, sameCause: unknown.cause === thrown },
  flippedFailing, flippedOk, durations, durationThrows, calls, lambda,
}));
process.exit(0);
`;

interface Probe {
  readonly unknown: {
    readonly tag: string;
    readonly isError: boolean;
    readonly sameCause: boolean;
  };
  readonly flippedFailing: unknown;
  readonly flippedOk: unknown;
  readonly durations: readonly unknown[];
  readonly durationThrows: boolean;
  readonly calls: readonly unknown[][];
  readonly lambda: {
    readonly ok: {
      readonly resolved: { readonly statusCode: number; readonly body: string };
    };
    readonly failure: {
      readonly resolved: { readonly statusCode: number; readonly body: string };
    };
    readonly defect: { readonly rejected: string };
    readonly hang: Readonly<Record<string, unknown>>;
  };
}

interface Fixture {
  readonly dir: string;
  readonly tsc: { readonly code: number; readonly output: string };
  readonly probe: () => Promise<Probe>;
}

let fixturePromise: Promise<Fixture> | undefined;

/** Writes every template and the probe into one project, links the workspace packages, runs tsc once. */
function fixture(): Promise<Fixture> {
  fixturePromise ??= (async (): Promise<Fixture> => {
    const files: Record<string, string> = {
      'probe.ts': PROBE,
      'package.json': '{"type":"module"}',
    };
    for (const id of IDS) files[id] = TEMPLATES[id].text(PACKAGES_STYLE);
    const dir = await makeProject(files);
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    let probed: Promise<Probe> | undefined;
    return {
      dir,
      tsc: { code: checked.code, output: checked.stdout + checked.stderr },
      probe: () => {
        probed ??= realPorts.exec
          .run(process.execPath, ['--conditions=@better-effect/source', 'probe.ts'], dir)
          .then((r) => {
            if (r.code !== 0) throw new Error(`probe failed (${String(r.code)}): ${r.stderr}`);
            return JSON.parse(r.stdout) as Probe;
          });
        return probed;
      },
    };
  })();
  return fixturePromise;
}

afterAll(cleanupProjects);

const FLIP_IMPORT = "import { flip } from './migrated/flip.ts';\nexport const f = flip;\n";

describe('generate', () => {
  it('[generate] an import of ./migrated/flip.ts with no file writes it from the template', async () => {
    const dir = await makeProject({ 'src/a.ts': FLIP_IMPORT });
    const project = await projectInfo(dir);
    const result = await generateModules(project, ['src/a.ts'], realPorts);
    expect(result).toEqual([
      {
        module: 'src/migrated/flip.ts',
        path: 'src/migrated/flip.ts',
        status: 'written',
      },
    ]);
    expect(await readFileText(dir, 'src/migrated/flip.ts')).toBe(
      TEMPLATES['src/migrated/flip.ts'].text(PACKAGES_STYLE),
    );
  });

  it('[generate] imports resolve relative to each importing file and any extension style', async () => {
    const dir = await makeProject({
      'src/sub/b.ts':
        "import { parseDurationMs } from '../migrated/duration.js';\nimport { UnknownFailure } from '../../airlocks/unknown.ts';\nexport const x = [parseDurationMs, UnknownFailure];\n",
      'src/a.ts':
        "import { parseDurationMs } from './migrated/duration';\nexport const y = parseDurationMs;\n",
    });
    const project = await projectInfo(dir);
    const result = await generateModules(project, ['src/sub/b.ts', 'src/a.ts'], realPorts);
    expect(result.map((f) => f.module).sort()).toEqual([
      'airlocks/unknown.ts',
      'src/migrated/duration.ts',
    ]);
    expect(result.every((f) => f.status === 'written')).toBe(true);
    expect(await readFileText(dir, 'airlocks/unknown.ts')).toBe(
      TEMPLATES['airlocks/unknown.ts'].text(PACKAGES_STYLE),
    );
  });

  it('[generate] a module that is already present is not overwritten and is reported', async () => {
    const dir = await makeProject({
      'src/a.ts': FLIP_IMPORT,
      'src/migrated/flip.ts': '// my own flip\nexport const flip = 1;\n',
    });
    const project = await projectInfo(dir);
    const result = await generateModules(project, ['src/a.ts'], realPorts);
    expect(result).toEqual([
      {
        module: 'src/migrated/flip.ts',
        path: 'src/migrated/flip.ts',
        status: 'present',
      },
    ]);
    expect(await readFileText(dir, 'src/migrated/flip.ts')).toBe(
      '// my own flip\nexport const flip = 1;\n',
    );
  });

  it('[generate] an import that is not a generated module is ignored', async () => {
    const dir = await makeProject({
      'src/a.ts': "import { x } from './migrated/other.ts';\nexport const y = x;\n",
    });
    const project = await projectInfo(dir);
    expect(await generateModules(project, ['src/a.ts'], realPorts)).toEqual([]);
  });

  it('[generate] each template type-checks in a fixture project against the workspace packages', async () => {
    const { tsc: checked } = await fixture();
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
  }, 60_000);

  it('[generate] UnknownFailure keeps cause and the module exports an explicit union (CK-06)', async () => {
    const { unknown } = await (await fixture()).probe();
    expect(unknown).toEqual({
      tag: 'UnknownFailure',
      isError: true,
      sameCause: true,
    });
    expect(TEMPLATES['airlocks/unknown.ts'].text(PACKAGES_STYLE)).toMatch(
      /export type \w+ = UnknownFailure\b/,
    );
  }, 60_000);

  it('[generate] flip swaps failure and success', async () => {
    const probed = await (await fixture()).probe();
    expect(probed.flippedFailing).toEqual({ kind: 'ok', value: 'boom' });
    expect(probed.flippedOk).toEqual({ kind: 'failure', error: 7 });
  }, 60_000);

  it('[generate] parseDurationMs reads the text grammar and throws outside it', async () => {
    const probed = await (await fixture()).probe();
    expect(probed.durations).toEqual([90_000, 250, 'Infinity']);
    expect(probed.durationThrows).toBe(true);
  }, 60_000);

  it('[generate] the console logger writes console calls with merged attributes', async () => {
    const { calls } = await (await fixture()).probe();
    expect(calls).toEqual([
      ['info', 'hello', { service: 'router', id: 1 }],
      ['warn', 'careful', { service: 'router', request: 'r1' }],
      ['error', 'bad', { service: 'router' }],
      ['debug', 'trace', { service: 'router', n: 2 }],
    ]);
  }, 60_000);

  it('[generate] lambda recipe: ok gives 200 with the body of the handle', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.ok).toEqual({
      resolved: { statusCode: 200, body: 'hello world' },
    });
  }, 60_000);

  it('[generate] lambda recipe: a typed failure becomes an error response naming the tag', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.failure.resolved.statusCode).toBeGreaterThanOrEqual(400);
    expect(lambda.failure.resolved.body).toContain('Busy');
  }, 60_000);

  it('[generate] lambda recipe: a defect is rethrown with the original error', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.defect).toEqual({ rejected: 'kaput' });
  }, 60_000);

  it('[generate] lambda recipe: abandonAfter ends an invocation whose op ignores the abort, and is required', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.hang).toHaveProperty('rejected');
    expect((await fixture()).tsc.output).not.toContain('abandonAfter');
  }, 60_000);

  it('[generate] importStyle kit changes the import specifiers inside templates', () => {
    for (const id of IDS) {
      const kit = TEMPLATES[id].text({ importStyle: 'kit', extension: '.ts' });
      const packages = TEMPLATES[id].text(PACKAGES_STYLE);
      expect(kit).not.toMatch(/from '@better-effect\/(core|wire|cache|schedule|test)'/);
      expect(packages).not.toContain("'@better-effect/kit'");
      if (/from '@better-effect\//.test(packages))
        expect(kit).toContain("from '@better-effect/kit'");
    }
  });

  it('[generate] the extension option changes relative specifiers', () => {
    for (const id of IDS) {
      for (const extension of ['.js', ''] as const) {
        const text = TEMPLATES[id].text({ importStyle: 'packages', extension });
        expect(text).not.toMatch(/from '\.{1,2}\/[^']*\.ts'/);
        if (extension === '') expect(text).not.toMatch(/from '\.{1,2}\/[^']*\.[jt]s'/);
      }
    }
  });
});
