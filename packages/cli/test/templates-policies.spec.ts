import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { FAKES } from './support/templates-transaction-fakes.ts';
import { PROBE as TRANSACTION_PROBE } from './support/templates-transaction-probe.ts';
import { printed, textOf } from './support/templates-transaction-fixture.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const POLICY_ID = 'airlocks/policies.ts';
const PROBE = String.raw`
import { database, network } from './src/policies.ts';
declare const process: { stdout: { write(text: string): void }; exit(code: number): never };
const attempts = [1, 2, 3, 4, 5, 6, 7];
const output = [0, 0.25, 1].map((random) => ({
  random,
  network: { times: network.times, waits: attempts.map((attempt) => network.policy({ attempt, random: () => random })) },
  database: { times: database.times, waits: attempts.map((attempt) => database.policy({ attempt, random: () => random })) },
}));
process.stdout.write(JSON.stringify(output));
process.exit(0);
`;

afterAll(cleanupProjects);

const OUTBOUND = [
  'airlocks/http.ts',
  'airlocks/fs.ts',
  'airlocks/pg.ts',
  'airlocks/mysql.ts',
  'airlocks/sqlite.ts',
  'airlocks/kysely.ts',
  'airlocks/drizzle.ts',
] as const;

function templateOf(id: string) {
  return Object.entries(TEMPLATES).find(([key]) => key === id)?.[1];
}

const policyImportProblems = (): readonly string[] =>
  (['packages', 'kit'] as const).flatMap((importStyle) =>
    OUTBOUND.flatMap((id) => {
      const template = templateOf(id);
      const text = template?.text({ importStyle, extension: '.ts' }) ?? '';
      const imports = text
        .split('\n')
        .filter((line) => line.startsWith('import ') && /\b(?:network|database)\b/u.test(line));
      const entry = id === 'airlocks/http.ts' || id === 'airlocks/fs.ts' ? 'network' : 'database';
      return imports.length === 1 &&
        imports[0] === `import { ${entry} } from '../src/policies.ts';` &&
        text.includes(`${entry}.times`) &&
        text.includes(`${entry}.policy`)
        ? []
        : [`${importStyle}:${id}`];
    }),
  );

const extensionProblems = (): readonly string[] =>
  (['packages', 'kit'] as const).flatMap((importStyle) =>
    OUTBOUND.flatMap((id) =>
      (['.ts', '.js', ''] as const).flatMap((extension) => {
        const template = templateOf(id);
        const text = template?.text({ importStyle, extension }) ?? '';
        const entry = id === 'airlocks/http.ts' || id === 'airlocks/fs.ts' ? 'network' : 'database';
        const expected = `import { ${entry} } from '../src/policies${extension}';`;
        const imports = text
          .split('\n')
          .filter((line) => line.startsWith('import ') && /\b(?:network|database)\b/u.test(line));
        return imports.length === 1 && imports[0] === expected
          ? []
          : [`${importStyle}:${id}:${extension}`];
      }),
    ),
  );

async function assertStandalonePolicy(layout: 'app' | 'nx', importStyle: 'packages' | 'kit') {
  const expected = layout === 'app' ? 'src/policies.ts' : 'libs/airlocks/src/policies.ts';
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: '@acme/app', dependencies: {} }),
    ...(layout === 'nx'
      ? { 'nx.json': '{}', 'pnpm-workspace.yaml': 'packages:\n  - libs/*\n' }
      : {}),
  });
  const generated = await generateModules(
    await projectInfo(dir, { importStyle, extension: '.ts' }),
    [],
    realPorts,
  );
  expect(generated).toStrictEqual([
    { module: 'airlocks/policies.ts', path: expected, status: 'written' },
  ]);
  const text = await readFileText(dir, expected);
  const packageName = importStyle === 'kit' ? '@better-effect/kit/core' : '@better-effect/core';
  expect(text).toContain(`from '${packageName}'`);
  expect(text).toContain('export const network');
  expect(text).toContain('export const database');
}

const transactionResult = (results: Readonly<Record<string, unknown>>, key: string) => {
  const found: unknown = results[key];
  const read = (field: string): unknown =>
    typeof found === 'object' && found !== null ? Reflect.get(found, field) : undefined;
  return {
    defect: read('defect'),
    kind: read('kind'),
    log: read('log'),
    name: read('name'),
    waits: read('waits'),
  };
};

async function transactionResults(
  policySource: string,
): Promise<Readonly<Record<string, unknown>>> {
  const dir = await makeProject({
    'fakes.mjs': FAKES,
    'probe.mjs': TRANSACTION_PROBE,
    'airlocks/kysely.ts': textOf('kysely'),
    'airlocks/drizzle.ts': textOf('drizzle'),
    'airlocks/sql-failures.ts': TEMPLATES['airlocks/sql-failures.ts'].text({
      importStyle: 'packages',
      extension: '.ts',
    }),
    'src/policies.ts': policySource,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core']);
  return await printed(dir, 'probe.mjs');
}

const policySource = (times: string, wait: string): string =>
  `export const network = { times: 3, policy: () => 0 };\nexport const database = { times: ${times}, policy: () => ${wait} };\n`;

async function policyOutput(): Promise<string | undefined> {
  const found = Object.entries(TEMPLATES).find(([id]) => id === POLICY_ID)?.[1];
  if (found === undefined) return undefined;
  const dir = await makeProject({
    'package.json': '{"type":"module"}',
    'probe.ts': PROBE,
    'src/policies.ts': found.text({ importStyle: 'packages', extension: '.ts' }),
  });
  await linkWorkspace(dir, ['core']);
  const ran = await realPorts.exec.run(
    execPath,
    ['--conditions=@better-effect/source', 'probe.ts'],
    dir,
  );
  return ran.stdout;
}

describe('policies template', () => {
  it('[POL311-01] airlocks/policies.ts gives both retry entries the capped waits', async () => {
    const output = await policyOutput();
    expect(output).toBe(
      JSON.stringify([
        {
          random: 0,
          network: { times: 3, waits: [0, 0, 0, 0, 0, 0, 0] },
          database: { times: 3, waits: [0, 0, 0, 0, 0, 0, 0] },
        },
        {
          random: 0.25,
          network: { times: 3, waits: [25, 50, 100, 200, 400, 500, 500] },
          database: { times: 3, waits: [25, 50, 100, 200, 400, 500, 500] },
        },
        {
          random: 1,
          network: { times: 3, waits: [100, 200, 400, 800, 1600, 2000, 2000] },
          database: { times: 3, waits: [100, 200, 400, 800, 1600, 2000, 2000] },
        },
      ]),
    );
  });

  it('[POL311-02] each outbound recipe imports and consumes its shared policy entry', async () => {
    expect(policyImportProblems()).toStrictEqual([]);
    for (const layout of ['app', 'nx'] as const)
      for (const importStyle of ['packages', 'kit'] as const)
        await assertStandalonePolicy(layout, importStyle);
  });

  it('[POL311-03] outbound policy imports keep each relative extension', () => {
    expect(extensionProblems()).toStrictEqual([]);
  });

  it('[POL311-12] transaction recipes use the policy budget once per commit retry', async () => {
    const one = await transactionResults(policySource('1', '16.25'));
    const two = await transactionResults(policySource('2', '16.25'));
    for (const library of ['kysely', 'drizzle']) {
      expect(transactionResult(one, `${library}:commitConflict`)).toMatchObject({
        kind: 'failure',
        name: 'SerializationFailure',
        waits: [17],
      });
      expect(transactionResult(two, `${library}:commitConflict`)).toMatchObject({
        kind: 'failure',
        name: 'SerializationFailure',
        waits: [17, 17],
      });
      expect(transactionResult(two, `${library}:commitConflictThenValue`)).toMatchObject({
        kind: 'ok',
        waits: [17],
      });
    }
  });

  it('[POL311-13] transaction recipes reject invalid counts and waits with field defects', async () => {
    const noRetries = await transactionResults(policySource('0', '0'));
    const zeroWait = await transactionResults(policySource('1', '0'));
    for (const library of ['kysely', 'drizzle']) {
      expect(transactionResult(noRetries, `${library}:commitConflict`)).toMatchObject({
        kind: 'failure',
        name: 'SerializationFailure',
        waits: [],
      });
      expect(transactionResult(zeroWait, `${library}:commitConflict`)).toMatchObject({
        kind: 'failure',
        name: 'SerializationFailure',
        waits: [0],
      });
    }
    for (const times of ['NaN', '-1', '1.5', 'Infinity']) {
      const results = await transactionResults(policySource(times, '0'));
      for (const library of ['kysely', 'drizzle']) {
        expect(transactionResult(results, `${library}:commitConflict`)).toMatchObject({
          defect: 'transaction: database.times must be a whole number of 0 or more',
          kind: 'defect',
          log: [],
          waits: [],
        });
      }
    }
    for (const wait of ['NaN', '-1', 'Infinity']) {
      const results = await transactionResults(policySource('1', wait));
      for (const library of ['kysely', 'drizzle']) {
        const result = transactionResult(results, `${library}:commitConflict`);
        expect(result).toMatchObject({
          defect:
            'transaction: database.policy must return milliseconds of 0 or more, or undefined',
          kind: 'defect',
          waits: [],
        });
        expect(result.log).not.toStrictEqual([]);
      }
    }
  });
});
