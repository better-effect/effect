import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { policyFiles } from './support/policies.ts';

const IDS = Object.entries(TEMPLATES)
  .filter(([id]) => id !== 'airlocks/policies.ts')
  .map(([, template]) => template.path);
const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const nodeTypes = dirname(createRequire(import.meta.url).resolve('@types/node/package.json'));
const NODE_TSCONFIG = FIXTURE_TSCONFIG.replace('"types":[]', '"types":["node"]');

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

function isProbe(value: unknown): value is Probe {
  return typeof value === 'object' && value !== null && 'lambda' in value && 'calls' in value;
}

async function runProbe(dir: string): Promise<Probe> {
  const ran = await realPorts.exec.run(
    process.execPath,
    ['--conditions=@better-effect/source', 'probe.ts'],
    dir,
  );
  if (ran.code !== 0) unreachable(`probe failed (${String(ran.code)}): ${ran.stderr}`);
  const parsed: unknown = JSON.parse(ran.stdout);
  return isProbe(parsed) ? parsed : unreachable(`probe printed ${ran.stdout}`);
}

async function fixture(): Promise<Fixture> {
  fixturePromise ??= (async (): Promise<Fixture> => {
    const files: Record<string, string> = {
      ...policyFiles(),
      'probe.ts': PROBE,
      'package.json': '{"type":"module"}',
    };
    for (const id of IDS) files[id] = TEMPLATES[id].text(PACKAGES_STYLE);
    const dir = await makeProject(files);
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test', 'sync']);
    await writeTree(dir, { 'tsconfig.json': NODE_TSCONFIG });
    await mkdir(join(dir, 'node_modules', '@types'), { recursive: true });
    await symlink(nodeTypes, join(dir, 'node_modules', '@types', 'node'));
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    let probed: Promise<Probe> | undefined;
    return {
      dir,
      tsc: { code: checked.code, output: checked.stdout + checked.stderr },
      probe: async () => {
        probed ??= runProbe(dir);
        return await probed;
      },
    };
  })();
  return await fixturePromise;
}

afterAll(cleanupProjects);

const FLIP_IMPORT = "import { flip } from './migrated/flip.ts';\nexport const f = flip;\n";

describe('generate', () => {
  it('[generate] an import of ./migrated/flip.ts with no file writes it from the template', async () => {
    const dir = await makeProject({ 'src/a.ts': FLIP_IMPORT });
    const project = await projectInfo(dir);
    const result = await generateModules(project, ['src/a.ts'], realPorts);
    expect(result).toStrictEqual([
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
    expect(result.map((f) => f.module).toSorted()).toStrictEqual([
      'airlocks/unknown.ts',
      'src/migrated/duration.ts',
    ]);
    expect(result.every((f) => f.status === 'written')).toBe(true);
    expect(await readFileText(dir, 'airlocks/unknown.ts')).toBe(
      `// better-effect template airlocks/unknown.ts ${CLI_VERSION}\n${TEMPLATES['airlocks/unknown.ts'].text(PACKAGES_STYLE)}`,
    );
  });

  it('[generate] a module that is already present is not overwritten and is reported', async () => {
    const dir = await makeProject({
      'src/a.ts': FLIP_IMPORT,
      'src/migrated/flip.ts': '// my own flip\nexport const flip = 1;\n',
    });
    const project = await projectInfo(dir);
    const result = await generateModules(project, ['src/a.ts'], realPorts);
    expect(result).toStrictEqual([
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
    expect(await generateModules(project, ['src/a.ts'], realPorts)).toStrictEqual([]);
  });

  it('[generate] each template type-checks in a fixture project against the workspace packages', async () => {
    const { tsc: checked } = await fixture();
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
  }, 60_000);

  it('[generate] airlocks/unknown.ts: UnknownFailure keeps cause and the module exports an explicit union (CK-06)', async () => {
    const { unknown } = await (await fixture()).probe();
    expect(unknown).toStrictEqual({
      tag: 'UnknownFailure',
      isError: true,
      sameCause: true,
    });
    expect(TEMPLATES['airlocks/unknown.ts'].text(PACKAGES_STYLE)).toMatch(
      /export type \w+ = UnknownFailure\b/,
    );
  }, 60_000);

  it('[generate] src/migrated/flip.ts: flip swaps failure and success', async () => {
    const probed = await (await fixture()).probe();
    expect(probed.flippedFailing).toStrictEqual({ kind: 'ok', value: 'boom' });
    expect(probed.flippedOk).toStrictEqual({ kind: 'failure', error: 7 });
  }, 60_000);

  it('[generate] src/migrated/duration.ts: parseDurationMs reads the text grammar and throws outside it', async () => {
    const probed = await (await fixture()).probe();
    expect(probed.durations).toStrictEqual([90_000, 250, 'Infinity']);
    expect(probed.durationThrows).toBe(true);
  }, 60_000);

  it('[generate] src/migrated/log.ts: the console logger writes console calls with merged attributes', async () => {
    const { calls } = await (await fixture()).probe();
    expect(calls).toStrictEqual([
      ['info', 'hello', { service: 'router', id: 1 }],
      ['warn', 'careful', { service: 'router', request: 'r1' }],
      ['error', 'bad', { service: 'router' }],
      ['debug', 'trace', { service: 'router', n: 2 }],
    ]);
  }, 60_000);

  it('[generate] airlocks/lambda.ts: ok gives 200 with the body of the handle', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.ok).toStrictEqual({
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
    expect(lambda.defect).toStrictEqual({ rejected: 'kaput' });
  }, 60_000);

  it('[POL311-08] [regression] keeps one policies id in the template registry', () => {
    const ids = Object.keys(TEMPLATES).filter((key) => key === 'airlocks/policies.ts');
    expect(ids).toStrictEqual(['airlocks/policies.ts']);
  });

  it('[generate] lambda recipe: abandonAfter ends an invocation whose op ignores the abort, and is required', async () => {
    const { lambda } = await (await fixture()).probe();
    expect(lambda.hang).toHaveProperty('rejected');
    expect((await fixture()).tsc.output).not.toContain('abandonAfter');
  }, 60_000);

  it('[generate][regression] importStyle kit changes the import specifiers inside templates', () => {
    expect(IDS).not.toHaveLength(0);
    for (const id of IDS) {
      const kit = TEMPLATES[id].text({ importStyle: 'kit', extension: '.ts' });
      const packages = TEMPLATES[id].text(PACKAGES_STYLE);
      expect(kit).not.toMatch(/from '@better-effect\/(core|wire|cache|schedule|test|sync)'/);
      expect(packages).not.toContain("'@better-effect/kit'");
      const expected = packages.replaceAll(
        /from '@better-effect\/(core|wire|cache|schedule|test|sync)'/gu,
        (_match, name: string) => `from '@better-effect/kit/${name}'`,
      );
      expect(kit).toBe(expected);
    }
  });

  it('[generate] the extension option changes relative specifiers', () => {
    expect(IDS).not.toHaveLength(0);
    for (const id of IDS) {
      for (const extension of ['.js', ''] as const) {
        const text = TEMPLATES[id].text({ importStyle: 'packages', extension });
        expect(text).not.toMatch(/from '\.{1,2}\/[^']*\.ts'/);
        if (extension === '') expect(text).not.toMatch(/from '\.{1,2}\/[^']*\.[jt]s'/);
      }
    }
  });
});
