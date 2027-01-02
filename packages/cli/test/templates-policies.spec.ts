import { mkdir, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { execPath } from 'node:process';
import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkAirlockTemplates } from '../src/check/airlock-templates.ts';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { valueOfOp } from './support/op-value.ts';
import { FAKES } from './support/templates-transaction-fakes.ts';
import { PROBE as TRANSACTION_PROBE } from './support/templates-transaction-probe.ts';
import { guardText, printed, textOf } from './support/templates-transaction-fixture.ts';
import { tscPath } from './support/templates-sql-cases.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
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
  'airlocks/mssql.ts',
  'airlocks/kysely.ts',
  'airlocks/drizzle.ts',
] as const;

function templateOf(id: string) {
  return Object.entries(TEMPLATES).find(([key]) => key === id)?.[1];
}

const entryOf = (id: string): 'network' | 'database' =>
  id === 'airlocks/http.ts' || id === 'airlocks/fs.ts' ? 'network' : 'database';

const policyImportsOf = (text: string): readonly string[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('import ') && /\b(?:network|database)\b/u.test(line));

const policyImportProblems = (): readonly string[] =>
  (['packages', 'kit'] as const).flatMap((importStyle) =>
    OUTBOUND.flatMap((id) => {
      const template = templateOf(id);
      const text = template?.text({ importStyle, extension: '.ts' }) ?? '';
      const imports = policyImportsOf(text);
      const entry = entryOf(id);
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
        const expected = `import { ${entryOf(id)} } from '../src/policies${extension}';`;
        const imports = policyImportsOf(text);
        return imports.length === 1 && imports[0] === expected
          ? []
          : [`${importStyle}:${id}:${extension}`];
      }),
    ),
  );

type TextOptions = Parameters<(typeof TEMPLATES)[(typeof OUTBOUND)[number]]['text']>[0];

const FIRST_READ = {
  importStyle: 'packages',
  extension: '.ts',
  policiesImport: './policies',
} as const;
const LATER_READ = {
  importStyle: 'kit',
  extension: '.js',
  policiesImport: '../src/policies',
} as const;

function countedOptions(later: () => typeof LATER_READ) {
  const reads: string[] = [];
  const next = <Name extends keyof typeof FIRST_READ>(name: Name) => {
    const again = reads.includes(name);
    reads.push(name);
    return again ? later()[name] : FIRST_READ[name];
  };
  const options: TextOptions = {
    get importStyle() {
      return next('importStyle');
    },
    get extension() {
      return next('extension');
    },
    get policiesImport() {
      return next('policiesImport');
    },
  };
  return { options, reads };
}

const repeatedReadProblems = (): readonly string[] =>
  OUTBOUND.filter((id) => {
    const { options, reads } = countedOptions(() => LATER_READ);
    const isFirst = TEMPLATES[id].text(options) === TEMPLATES[id].text(FIRST_READ);
    return !isFirst || reads.toSorted().join() !== 'extension,importStyle,policiesImport';
  });

const USE_EVERY_RECIPE = OUTBOUND.map((id) => `import '../${id}';\n`).join('');
const NODE_TYPES = dirname(createRequire(import.meta.url).resolve('@types/node/package.json'));
const GENERATED_TSCONFIG = FIXTURE_TSCONFIG.replace('"types":[]', '"types":["node"]').replace(
  '"airlocks"',
  '"airlocks","libs"',
);

async function assertGeneratedProject(layout: 'app' | 'nx', importStyle: 'packages' | 'kit') {
  const moduleFolder = layout === 'app' ? 'airlocks' : 'libs/airlocks/src';
  const policiesFile = layout === 'app' ? 'src/policies.ts' : 'libs/airlocks/src/policies.ts';
  const specifier = layout === 'app' ? '../src/policies.ts' : './policies.ts';
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: '@acme/app', type: 'module', dependencies: {} }),
    'tsconfig.json': GENERATED_TSCONFIG,
    'src/use.ts': USE_EVERY_RECIPE,
    ...(layout === 'nx' ? { 'nx.json': '{}' } : {}),
  });
  const project = await projectInfo(dir, { importStyle, extension: '.ts' });
  const generated = await generateModules(project, ['src/use.ts'], realPorts);
  expect(generated.map((file) => file.module)).not.toContain(POLICY_ID);
  const policies = await readFileText(dir, policiesFile);
  const packageName = importStyle === 'kit' ? '@better-effect/kit/core' : '@better-effect/core';
  expect(policies).toContain(`from '${packageName}'`);
  expect(policies).toContain('export const network');
  expect(policies).toContain('export const database');
  for (const id of OUTBOUND) {
    const recipe = await readFileText(dir, `${moduleFolder}/${id.slice('airlocks/'.length)}`);
    expect(policyImportsOf(recipe)).toStrictEqual([
      `import { ${entryOf(id)} } from '${specifier}';`,
    ]);
  }
  expect(await valueOfOp(checkAirlockTemplates(project, realPorts))).toStrictEqual([]);
  await linkWorkspace(dir, ['core', 'kit']);
  await mkdir(join(dir, 'node_modules', '@types'), { recursive: true });
  await symlink(NODE_TYPES, join(dir, 'node_modules', '@types', 'node'));
  const checked = await realPorts.exec.run(
    execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  expect(checked.stdout + checked.stderr).toBe('');
  expect(checked.code).toBe(0);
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
    'airlocks/transaction-guard.ts': guardText(),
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

const policySource = (times: string, policy: string): string =>
  `export const network = { times: 3, policy: () => 0 };\nexport const database = { times: ${times}, policy: ${policy} };\n`;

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
  it('[POL311-01] [regression] airlocks/policies.ts gives both retry entries the capped waits', async () => {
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

  it('[POL311-02] [regression] each outbound recipe imports and consumes its shared policy entry', async () => {
    expect(policyImportProblems()).toStrictEqual([]);
    const dir = await makeProject({ 'package.json': '{"name":"@acme/app"}' });
    expect(await generateModules(await projectInfo(dir), [], realPorts)).toStrictEqual([]);
  });

  it(
    '[POL311-03] [regression] outbound policy imports keep each relative extension',
    async () => {
      expect(extensionProblems()).toStrictEqual([]);
      for (const layout of ['app', 'nx'] as const)
        for (const importStyle of ['packages', 'kit'] as const)
          await assertGeneratedProject(layout, importStyle);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[POL311-32] each outbound recipe reads each rendering option once', () => {
    expect(repeatedReadProblems()).toStrictEqual([]);
    for (const id of OUTBOUND) {
      const failing = countedOptions(() => panic(new Error('second read')));
      expect(TEMPLATES[id].text(failing.options), id).toBe(TEMPLATES[id].text(FIRST_READ));
      const broken: TextOptions = {
        importStyle: 'packages',
        get extension(): '.ts' {
          return panic(new Error('first read'));
        },
      };
      expect(() => TEMPLATES[id].text(broken), id).toThrow('first read');
    }
  });

  it(
    '[POL311-12] [regression] transaction recipes use the policy budget once per commit retry',
    async () => {
      const one = await transactionResults(policySource('1', '() => 16.25'));
      const two = await transactionResults(policySource('2', '() => 16.25'));
      const stopped = await transactionResults(
        policySource('2', '({ attempt }) => (attempt === 1 ? 16.25 : undefined)'),
      );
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
        expect(transactionResult(stopped, `${library}:commitConflict`)).toMatchObject({
          kind: 'failure',
          name: 'SerializationFailure',
          waits: [17],
        });
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[POL311-13] [regression] transaction recipes reject invalid counts and waits with field defects',
    async () => {
      const noRetries = await transactionResults(policySource('0', '() => 0'));
      const zeroWait = await transactionResults(policySource('1', '() => 0'));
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
      for (const times of ['NaN', '-1', '1.5', 'Infinity', 'Number.MAX_SAFE_INTEGER + 1']) {
        const results = await transactionResults(policySource(times, '() => undefined'));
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
        const results = await transactionResults(policySource('1', `() => ${wait}`));
        for (const library of ['kysely', 'drizzle']) {
          const oneTry = transactionResult(noRetries, `${library}:commitConflict`);
          const result = transactionResult(results, `${library}:commitConflict`);
          expect(result).toMatchObject({
            defect:
              'transaction: database.policy must return milliseconds of 0 or more, or undefined',
            kind: 'defect',
            waits: [],
          });
          expect(result.log).toStrictEqual(oneTry.log);
        }
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
