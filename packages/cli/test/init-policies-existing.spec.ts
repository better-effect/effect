import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { generateModules } from '../src/generate.ts';
import { repairLoop } from '../src/repair.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { CODEMOD_OK, CWD, world as makeWorld } from './support/upgrade-fakes.ts';
import { FAKE_BASE, INSTALLED, fakeStages, projectPorts } from './support/upgrade-format.ts';
import { fieldOf, record } from './support/upgrade-records.ts';

afterAll(cleanupProjects);

const APP = 'src/policies.ts';
const LIBRARY = 'libs/airlocks/src/policies.ts';
const OTHER = 'src/other.ts';
const LAYOUTS = [APP, LIBRARY] as const;

const UNDECLARED_ERROR = [
  "import { op } from '@better-effect/core';",
  "export class Boom { readonly name = 'Boom'; }",
  'export const failing = (target: string) =>',
  "  op<{ errors: Boom }>('failing')(async ({ fail }) => fail(new Boom()));",
  "export const caller = op('caller')(async ({ use }) => use(failing('x')));",
  '',
].join('\n');

const UNKNOWN_CLASSIFY = [
  "import { airlock } from '@better-effect/core';",
  "export class Boom { readonly name = 'Boom'; }",
  'export const call = airlock<Boom>({ classify: (cause) => cause, retryOnError: false });',
  '',
].join('\n');

const WIRED = [
  "import { wire } from '@better-effect/wire';",
  "import { configFactories } from './config.ts';",
  'const layer = { ...configFactories };',
  'const rt = wire(layer);',
  'console.log(rt);',
  '',
].join('\n');

const CONFIG = [
  'export interface RouterConfig { readonly stage: string }',
  "export const configFactories = { routerConfig: (): RouterConfig => ({ stage: 'prod' }) };",
  '',
].join('\n');

const EFFECT_CODE = [
  "import { Effect } from 'effect';",
  'export const plain = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

const importOf = (path: string): string =>
  path === LIBRARY ? "import '../libs/airlocks/src/policies.ts';\n" : "import './policies.ts';\n";

async function existingProject(path: string, text: string): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'app',
      type: 'module',
      engines: { node: '>=20' },
      bin: { a: `./${path}`, b: OTHER },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    ...(path === LIBRARY ? { 'nx.json': '{}', 'libs/airlocks/src/config.ts': CONFIG } : {}),
    'src/config.ts': CONFIG,
    'src/index.ts': importOf(path),
    [path]: text,
    [OTHER]: text,
  });
  await linkWorkspace(dir, ['core', 'wire']);
  return dir;
}

const quietStages = (): Partial<UpgradeStages> =>
  fakeStages([], { findings: 0 }, { codemodChanged: [], generated: [], install: INSTALLED });

interface Upgraded {
  readonly code: number;
  readonly policies: string;
  readonly other: string;
  readonly notes: unknown;
}

async function upgraded(
  path: string,
  text: string,
  real: Partial<UpgradeStages>,
): Promise<Upgraded> {
  const dir = await existingProject(path, text);
  const stages = { ...quietStages(), ...real };
  const code = await valueOfOp(upgrade({ ...FAKE_BASE, cwd: dir, stages }, projectPorts()));
  const stored: unknown = JSON.parse(await readFileText(dir, 'be-migration/upgrade.json'));
  return {
    code,
    policies: await readFileText(dir, path),
    other: await readFileText(dir, OTHER),
    notes: fieldOf(stored, 'notes'),
  };
}

function switchingWorld(from: string) {
  const found = makeWorld();
  found.files.set(`${CWD}/src/index.ts`, "import '../airlocks/http.ts';\n");
  if (from === LIBRARY) found.files.set(`${CWD}/nx.json`, '{}');
  return found;
}

const policyWrites = (writes: readonly string[]): readonly string[] =>
  writes.filter((file) => file.endsWith('/policies.ts'));

describe('an existing policies file', () => {
  it(
    '[POL311-34] repair widens no spec in the policies file',
    async () => {
      const { repair } = DEFAULT_STAGES;
      for (const path of LAYOUTS) {
        const result = await upgraded(path, UNDECLARED_ERROR, { repair });
        expect(result.notes).toContain(`init: policies = ${path} (present)`);
        expect(result.other).toContain('ErrorOf<ReturnType<typeof failing>>');
        expect(result.policies).toBe(UNDECLARED_ERROR);
        expect(result.code).toBe(3);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[POL311-35] repair rewrites no classify function in the policies file',
    async () => {
      const { generate, repair } = DEFAULT_STAGES;
      for (const path of LAYOUTS) {
        const result = await upgraded(path, UNKNOWN_CLASSIFY, { generate, repair });
        expect(result.notes).toContain(`init: policies = ${path} (present)`);
        expect(result.other).toContain('new UnknownFailure({ cause })');
        expect(result.policies).toBe(UNKNOWN_CLASSIFY);
        expect(result.code).toBe(3);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[POL311-36] compose rewrites no entry that is the policies file',
    async () => {
      const { compose } = DEFAULT_STAGES;
      for (const path of LAYOUTS) {
        const result = await upgraded(path, WIRED, { compose });
        expect(result.notes).toContain(`init: policies = ${path} (present)`);
        expect(result.other).toContain('satisfies Factories<');
        expect(result.policies).toBe(WIRED);
        expect(result.code).toBe(0);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[POL311-37] [regression] the codemod leaves Effect code in the policies file',
    async () => {
      const plugin = await loadRealPlugin();
      const codemod: UpgradeStages['codemod'] = async (options, ports) =>
        valueOfOp(runCodemod({ ...options, plugin }, ports));
      for (const path of LAYOUTS) {
        const result = await upgraded(path, EFFECT_CODE, { codemod });
        expect(result.notes).toContain(`init: policies = ${path} (present)`);
        expect(result.other).not.toContain("from 'effect'");
        expect(result.policies).toBe(EFFECT_CODE);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[POL311-38] [regression] a failed listing of airlocks stops generation before any write', async () => {
    for (const layout of LAYOUTS) {
      for (const failing of [[1], [2], [1, 2]]) {
        const found = switchingWorld(layout);
        let listed = 0;
        const fs = {
          ...found.ports.fs,
          list: async (dir: string) => {
            if (dir !== `${CWD}/airlocks`) return found.ports.fs.list(dir);
            listed += 1;
            return failing.includes(listed)
              ? Promise.reject(new Error('listing denied'))
              : found.ports.fs.list(dir);
          },
        };
        const project = await projectInfo(CWD, { packageJSON: { name: 'app' } });
        await expect(
          generateModules(project, ['src/index.ts'], { ...found.ports, fs }),
        ).rejects.toThrow('listing denied');
        expect(found.writes).toStrictEqual([]);
      }
    }
  });

  it('[POL311-39] [regression] a layout switch after init stops with one policies file', async () => {
    for (const from of LAYOUTS) {
      const found = switchingWorld(from);
      const codemod: UpgradeStages['codemod'] = async () => {
        if (from === LIBRARY) found.files.delete(`${CWD}/nx.json`);
        else found.files.set(`${CWD}/nx.json`, '{}');
        return Promise.resolve(CODEMOD_OK);
      };
      const stages = { ...quietStages(), codemod, generate: DEFAULT_STAGES.generate };
      expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, found.ports))).not.toBe(0);
      const notes = record(found).notes.join('\n');
      expect(notes).toContain('Airlock placement changed during generation');
      expect(policyWrites(found.writes)).toStrictEqual([`${CWD}/${from}`]);
    }
  });

  it(
    '[POL311-40] repairLoop reads the policies path once and keeps the errors of that file',
    async () => {
      const dir = await existingProject(APP, UNDECLARED_ERROR);
      let reads = 0;
      const options = {
        maxRounds: 5,
        get policiesFile(): string {
          reads += 1;
          return reads === 1 ? APP : OTHER;
        },
      };
      const result = await valueOfOp(repairLoop(await projectInfo(dir), realPorts, options));
      expect(await readFileText(dir, APP)).toBe(UNDECLARED_ERROR);
      expect(reads).toBe(1);
      expect(result.changedFiles).toStrictEqual([OTHER]);
      expect([...new Set(result.remaining.map((found) => found.file))]).toStrictEqual([APP]);
      expect(result.exitCode).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
