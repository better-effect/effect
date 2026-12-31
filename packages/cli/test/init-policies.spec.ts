import { run as runOp } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import { DEFAULT_STAGES } from '../src/upgrade.ts';
import { RELEASE_VERSIONS } from '../src/deps.ts';
import { CWD, CODEMOD_OK, fakes, world as makeWorld } from './support/upgrade-fakes.ts';
import { dependenciesOf, record, worldJSON } from './support/upgrade-records.ts';
import { FAKE_BASE, INSTALLED, fakeStages, formatterWorld } from './support/upgrade-format.ts';
import { valueOfOp } from './support/op-value.ts';

const POLICY_PATH = `${FAKE_BASE.cwd}/src/policies.ts`;
const APP = 'src/policies.ts';
const LIBRARY = 'libs/airlocks/src/policies.ts';

type Style = 'packages' | 'kit';

function cleanProject(path: string) {
  const found = makeWorld();
  found.files.set(
    `${CWD}/package.json`,
    '{"name":"app","engines":{"node":">=20"},"dependencies":{}}',
  );
  found.files.set(`${CWD}/src/index.ts`, 'export {};\n');
  found.files.set(`${CWD}/node_modules/.bin/oxfmt`, '');
  if (path === LIBRARY) found.files.set(`${CWD}/nx.json`, '{}');
  return found;
}

function seedPolicy(
  found: ReturnType<typeof makeWorld>,
  path: string,
  style: Style = 'packages',
): string {
  const source = style === 'kit' ? '@better-effect/kit/core' : '@better-effect/core';
  const text = [
    `import { AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_FACTOR, AIRLOCK_RETRY_MAX_DELAY, AIRLOCK_RETRY_TIMES } from '${source}';`,
    `import type { Policy } from '${source}';`,
    '',
    'function backoff(base: number, maximum: number): Policy {',
    '  return ({ attempt, random }) => random() * Math.min(maximum, base * AIRLOCK_RETRY_FACTOR ** (attempt - 1));',
    '}',
    '',
    ...['network', 'database'].flatMap((name) => [
      `export const ${name} = {`,
      '  times: AIRLOCK_RETRY_TIMES,',
      '  policy: backoff(AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_MAX_DELAY),',
      '};',
      '',
    ]),
  ].join('\n');
  found.files.set(`${CWD}/${path}`, text);
  return text;
}

function settings(importStyle: Style, stop = false): UpgradeOptions {
  const { stages } = fakes({
    codemod: { ...CODEMOD_OK, changedFiles: [] },
    ...(stop ? { throwIn: 'codemod' } : {}),
  });
  return {
    ...FAKE_BASE,
    importStyle,
    install: false,
    stages: {
      ...stages,
      planDependencies: DEFAULT_STAGES.planDependencies,
      applyDependencies: DEFAULT_STAGES.applyDependencies,
    },
  };
}

async function dependencyCase(path: string, style: Style, restart: boolean): Promise<unknown> {
  const found = cleanProject(path);
  const target = `${CWD}/${path}`;
  const name = style === 'kit' ? '@better-effect/kit' : '@better-effect/core';
  if (restart) {
    expect(await valueOfOp(upgrade(settings(style, true), found.ports))).not.toBe(0);
    expect(record(found).notes.join('\n')).toContain('boom in codemod');
    expect(dependenciesOf(worldJSON(found, 'package.json'))[name]).toBeUndefined();
    expect(found.execCalls.some((call) => call.args.includes(target))).toBe(true);
    const changed = (found.files.get(target) ?? '')
      .replaceAll("'", '"')
      .replaceAll(';', '')
      .replaceAll(' } from', ',\n} from')
      .replaceAll('\n', '\r\n');
    expect(changed).toContain(',\r\n} from');
    found.files.set(target, changed);
    found.execCalls.length = 0;
  }
  const bytes = found.files.get(target);
  expect(await valueOfOp(upgrade(settings(style), found.ports))).toBe(0);
  expect(found.writes.filter((file) => file === target)).toStrictEqual([target]);
  const report = worldJSON(found, 'be-migration/report.json');
  if (restart) {
    expect(found.files.get(target)).toBe(bytes);
    expect(record(found).notes).toContain(`init: policies = ${path} (present)`);
    expect(found.execCalls.flatMap((call) => call.args)).not.toContain(target);
    expect(report).not.toHaveProperty('generated.policies');
    expect(found.files.get(`${CWD}/be-migration/report.md`)).not.toContain('Policies:');
  } else {
    expect(report).toMatchObject({ generated: { policies: path } });
  }
  return dependenciesOf(worldJSON(found, 'package.json'))[name];
}

function driverProject(path: string) {
  const found = cleanProject(path);
  found.files.set(
    `${CWD}/package.json`,
    '{"name":"app","engines":{"node":">=20"},"dependencies":{"pg":"8"}}',
  );
  return found;
}

const recipePaths = (path: string): readonly string[] =>
  ['sql-failures', 'pg'].map((name) =>
    path === LIBRARY ? `libs/airlocks/src/${name}.ts` : `airlocks/${name}.ts`,
  );

describe('init policies', () => {
  it('[POL311-04] [regression] writes policies during init when no recipe imports it', async () => {
    for (const [path, expected] of [
      [APP, 'src/policies.ts'],
      [LIBRARY, 'libs/airlocks/src/policies.ts'],
    ] as const) {
      const world = cleanProject(path);
      const stages = fakeStages(
        [],
        { findings: 0 },
        { codemodChanged: [], generated: [], install: INSTALLED },
      );
      const result = await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports));
      const target = `${CWD}/${path}`;
      const report = worldJSON(world, 'be-migration/report.json');
      expect(result).toBe(0);
      expect(world.files.get(target) ?? '').toContain('export const network');
      expect(world.files.get(target) ?? '').toContain('export const database');
      expect(world.writes.filter((written) => written === target)).toStrictEqual([target]);
      expect(record(world).notes).toContain(`init: policies = ${expected} (written)`);
      expect(report).toMatchObject({ generated: { policies: expected } });
      expect(report).toHaveProperty('generated.airlocks', []);
      expect(report).toHaveProperty('generated.helpers', []);
      expect(world.files.get(`${CWD}/be-migration/report.md`)).toContain(`Policies: ${expected}`);

      const edited = 'export const mine = true;\r\n';
      world.files.set(target, edited);
      world.execCalls.length = 0;
      expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).toBe(0);
      expect(record(world).notes).toContain(`init: policies = ${expected} (present)`);
      expect(world.files.get(target)).toBe(edited);
      expect(world.writes.filter((written) => written === target)).toStrictEqual([target]);
      expect(world.execCalls.flatMap((call) => call.args)).not.toContain(target);
      const second = worldJSON(world, 'be-migration/report.json');
      expect(second).not.toHaveProperty('generated.policies');
      expect(second).toHaveProperty('generated.airlocks', []);
      expect(second).toHaveProperty('generated.helpers', []);
      expect(world.files.get(`${CWD}/be-migration/report.md`)).not.toContain('Policies:');
    }
  });

  it('[POL311-05] [regression] leaves a concurrent creator file unchanged', async () => {
    for (const [path, expected] of [
      [APP, 'src/policies.ts'],
      [LIBRARY, 'libs/airlocks/src/policies.ts'],
    ] as const) {
      const world = cleanProject(path);
      const target = `${CWD}/${path}`;
      const bytes = 'export const mine = true;\r\n';
      const fs = {
        ...world.ports.fs,
        createText: async (created: string, text: string) => {
          if (created !== target) return world.ports.fs.writeText(created, text);
          world.files.set(created, bytes);
          return Promise.reject(Object.assign(new Error('exists'), { code: 'EEXIST' }));
        },
      };
      const stages = fakeStages(
        [],
        { findings: 0 },
        { codemodChanged: [], generated: [], install: INSTALLED },
      );
      expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, { ...world.ports, fs }))).toBe(0);
      expect(world.files.get(target)).toBe(bytes);
      expect(record(world).notes).toContain(`init: policies = ${expected} (present)`);
      const report = worldJSON(world, 'be-migration/report.json');
      expect(report).not.toHaveProperty('generated.policies');
      expect(report).toHaveProperty('generated.airlocks', []);
      expect(report).toHaveProperty('generated.helpers', []);
      expect(world.files.get(`${CWD}/be-migration/report.md`)).not.toContain('Policies:');
      expect(world.writes.filter((written) => written === target)).toStrictEqual([]);
      expect(world.execCalls.flatMap((call) => call.args)).not.toContain(target);
    }
  });

  it('[POL311-06] [regression] an unreadable target stops init without creating the file', async () => {
    const world = formatterWorld([], []);
    const fs = {
      ...world.ports.fs,
      exists: async (path: string) =>
        path === POLICY_PATH ? Promise.reject(new Error('denied')) : world.ports.fs.exists(path),
    };
    const stages = fakeStages(
      [],
      { findings: 0 },
      {
        codemodChanged: [],
        generated: [],
        install: INSTALLED,
      },
    );
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, { ...world.ports, fs }))).not.toBe(0);
    expect(world.files.has(POLICY_PATH)).toBe(false);
    expect(record(world).notes.join('\n')).toContain('denied');
  });

  it('[POL311-07] [regression] an injected detection-only init keeps its lines', async () => {
    const world = formatterWorld([], []);
    const stages = {
      ...fakeStages(
        [],
        { findings: 0 },
        {
          codemodChanged: [],
          generated: [],
          install: INSTALLED,
        },
      ),
      init: async () =>
        Promise.resolve({ detections: [], airlocks: [], changedFiles: [], lines: ['from test'] }),
    };
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).toBe(0);
    expect(record(world).notes).toContain('from test');
    expect(world.files.has(POLICY_PATH)).toBe(false);
  });

  it('[POL311-09] [regression] refuses a stale placement before writing', async () => {
    const world = formatterWorld([], []);
    const stages = {
      ...fakeStages(
        [],
        { findings: 0 },
        {
          codemodChanged: [],
          generated: [],
          install: INSTALLED,
        },
      ),
      init: async () =>
        Promise.resolve({
          detections: [],
          airlocks: [],
          changedFiles: [],
          lines: [],
          policiesFile: LIBRARY,
        }),
    };
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).not.toBe(0);
    expect(record(world).notes.join('\n')).toContain('Airlock placement changed during init');
    expect(world.writes.filter((file) => file.endsWith('/policies.ts'))).toStrictEqual([]);
  });

  it('[POL311-10] [regression] a failed policy write can succeed on retry', async () => {
    const world = formatterWorld([], []);
    const fs = {
      ...world.ports.fs,
      createText: async (path: string, text: string) =>
        path === POLICY_PATH
          ? Promise.reject(new Error('disk full'))
          : world.ports.fs.writeText(path, text),
    };
    const stages = fakeStages(
      [],
      { findings: 0 },
      {
        codemodChanged: [],
        generated: [],
        install: INSTALLED,
      },
    );
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, { ...world.ports, fs }))).not.toBe(0);
    expect(world.files.has(POLICY_PATH)).toBe(false);
    expect(record(world).notes.join('\n')).toContain('disk full');
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports))).toBe(0);
    expect(world.files.get(POLICY_PATH)).toContain('export const network');
  });

  it('[POL311-11] [regression] an abort while checking the target prevents creation', async () => {
    const world = formatterWorld([], []);
    const controller = cancellation();
    const reason = new Error('stop at policies');
    const fs = {
      ...world.ports.fs,
      exists: async (path: string) => {
        if (path === POLICY_PATH) controller.abort(reason);
        return await world.ports.fs.exists(path);
      },
    };
    const stages = fakeStages(
      [],
      { findings: 0 },
      {
        codemodChanged: [],
        generated: [],
        install: INSTALLED,
      },
    );
    const outcome = await runOp(
      upgrade({ ...FAKE_BASE, stages }, { ...world.ports, fs }, { signal: controller.signal }),
    );
    expect(outcome.kind).not.toBe('ok');
    expect(controller.signal.aborted).toBe(true);
    expect(world.files.has(POLICY_PATH)).toBe(false);
  });

  it('[POL311-15] [regression] uninterrupted app upgrade declares core', async () => {
    expect(await dependencyCase(APP, 'packages', false)).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-16] [regression] uninterrupted app upgrade declares kit', async () => {
    expect(await dependencyCase(APP, 'kit', false)).toBe(RELEASE_VERSIONS['@better-effect/kit']);
  });

  it('[POL311-17] [regression] uninterrupted Nx upgrade declares core', async () => {
    expect(await dependencyCase(LIBRARY, 'packages', false)).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-18] [regression] uninterrupted Nx upgrade declares kit', async () => {
    expect(await dependencyCase(LIBRARY, 'kit', false)).toBe(
      RELEASE_VERSIONS['@better-effect/kit'],
    );
  });

  it('[POL311-19] [regression] restarted app upgrade declares core', async () => {
    expect(await dependencyCase(APP, 'packages', true)).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-20] [regression] restarted app upgrade declares kit', async () => {
    expect(await dependencyCase(APP, 'kit', true)).toBe(RELEASE_VERSIONS['@better-effect/kit']);
  });

  it('[POL311-21] [regression] restarted Nx upgrade declares core', async () => {
    expect(await dependencyCase(LIBRARY, 'packages', true)).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-22] [regression] restarted Nx upgrade declares kit', async () => {
    expect(await dependencyCase(LIBRARY, 'kit', true)).toBe(RELEASE_VERSIONS['@better-effect/kit']);
  });

  it('[POL311-23] [regression] a retained policy does not replace a declared package version', async () => {
    for (const style of ['packages', 'kit'] as const) {
      const world = cleanProject(APP);
      const name = style === 'kit' ? '@better-effect/kit' : '@better-effect/core';
      seedPolicy(world, APP, style);
      for (const field of ['dependencies', 'devDependencies'] as const) {
        const manifest = { name: 'app', engines: { node: '>=20' }, [field]: { [name]: '9.9.9' } };
        world.files.set(`${CWD}/package.json`, JSON.stringify(manifest));
        expect(await valueOfOp(upgrade(settings(style), world.ports))).toBe(0);
        expect(worldJSON(world, 'package.json')).toStrictEqual(manifest);
      }
    }
  });

  it('[POL311-24] [regression] an empty or unrelated policy file adds no dependency', async () => {
    const world = cleanProject(APP);
    const target = `${CWD}/${APP}`;
    for (const text of [
      '',
      "import { op } from '@better-effect/core';\nexport const network = op;\n",
    ]) {
      world.files.set(target, text);
      expect(await valueOfOp(upgrade(settings('packages'), world.ports))).toBe(0);
      expect(dependenciesOf(worldJSON(world, 'package.json'))).toStrictEqual({});
      expect(world.files.get(target)).toBe(text);
      expect(world.writes).not.toContain(target);
    }
  });

  it('[POL311-25] [regression] a policy replaced before dependency discovery contributes no stale import', async () => {
    const world = cleanProject(APP);
    const target = `${CWD}/${APP}`;
    const original = seedPolicy(world, APP);
    expect(original).toContain('export const network');
    const changed = `${original.replace('network', 'local')}import '@better-effect/wire';\n`;
    const options = settings('packages');
    const generate = async (): Promise<readonly never[]> => {
      world.files.set(target, changed);
      return Promise.resolve([]);
    };
    const stages = { ...options.stages, generate };
    expect(await valueOfOp(upgrade({ ...options, stages }, world.ports))).toBe(0);
    expect(dependenciesOf(worldJSON(world, 'package.json'))).toStrictEqual({});
    expect(world.files.get(target)).toBe(changed);
  });

  it('[POL311-26] [regression] a failed policy read during dependency discovery stops the manifest write', async () => {
    const world = cleanProject(APP);
    const target = `${CWD}/${APP}`;
    seedPolicy(world, APP);
    const options = settings('packages');
    let denied = false;
    const generate = async (): Promise<readonly never[]> => {
      denied = true;
      return Promise.resolve([]);
    };
    const stages = { ...options.stages, generate };
    const fs = {
      ...world.ports.fs,
      readText: async (path: string) =>
        denied && path === target
          ? Promise.reject(new Error('no policy read'))
          : world.ports.fs.readText(path),
    };
    expect(await valueOfOp(upgrade({ ...options, stages }, { ...world.ports, fs }))).not.toBe(0);
    expect(record(world).notes.join('\n')).toContain('no policy read');
    expect(world.writes).not.toContain(`${CWD}/package.json`);
    expect(await valueOfOp(upgrade(settings('packages'), world.ports))).toBe(0);
    expect(dependenciesOf(worldJSON(world, 'package.json'))['@better-effect/core']).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-27] [regression] cancelling the retained policy read leaves the manifest alone', async () => {
    const world = cleanProject(APP);
    const target = `${CWD}/${APP}`;
    seedPolicy(world, APP);
    const controller = cancellation();
    const options = settings('packages');
    let ready = false;
    const generate = async (): Promise<readonly never[]> => {
      ready = true;
      return Promise.resolve([]);
    };
    const stages = { ...options.stages, generate };
    const fs = {
      ...world.ports.fs,
      readText: async (path: string) => {
        if (ready && path === target) controller.abort(new Error('stop in deps'));
        return world.ports.fs.readText(path);
      },
    };
    const result = await runOp(
      upgrade({ ...options, stages }, { ...world.ports, fs }, { signal: controller.signal }),
    );
    expect(result.kind).not.toBe('ok');
    expect(controller.signal.aborted).toBe(true);
    expect(world.writes).not.toContain(`${CWD}/package.json`);
  });

  it('[POL311-28] [regression] a failed manifest rename can resume with the original policy', async () => {
    const world = cleanProject(LIBRARY);
    const target = `${CWD}/${LIBRARY}`;
    const manifest = `${CWD}/package.json`;
    const fs = {
      ...world.ports.fs,
      rename: async (from: string, to: string) =>
        to === manifest
          ? Promise.reject(new Error('manifest busy'))
          : world.ports.fs.rename(from, to),
    };
    expect(await valueOfOp(upgrade(settings('kit'), { ...world.ports, fs }))).not.toBe(0);
    expect(record(world).notes.join('\n')).toContain('manifest busy');
    const bytes = world.files.get(target);
    expect(bytes).toContain('export const network');
    expect(dependenciesOf(worldJSON(world, 'package.json'))['@better-effect/kit']).toBeUndefined();
    expect(await valueOfOp(upgrade(settings('kit'), world.ports))).toBe(0);
    expect(dependenciesOf(worldJSON(world, 'package.json'))['@better-effect/kit']).toBe(
      RELEASE_VERSIONS['@better-effect/kit'],
    );
    expect(world.files.get(target)).toBe(bytes);
    expect(world.writes.filter((file) => file === target)).toStrictEqual([target]);
  });

  it('[POL311-29] [regression] edited and incomplete templates do not request the template dependency', async () => {
    const world = cleanProject(APP);
    const target = `${CWD}/${APP}`;
    const text = seedPolicy(world, APP);
    expect(text).toContain('export const network');
    const alternatives = [
      text.replace('AIRLOCK_RETRY_BASE', 'AIRLOCK_RETRY_BASE as base'),
      text.replace('@better-effect/core', '@better-effect/wire'),
      text.replace('import {', 'import type {'),
      text.replace('network', 'local'),
      text.replace('random()', '(random())'),
      text.replace('random()', 'random?.()'),
      text.replace('random()', 'random() + random()'),
      text.replace('random()', 'random() as number'),
      text.replace('random()', 'random() satisfies number'),
      text.replace('random()', 'random()!'),
      text.slice(0, text.indexOf('export const network')),
      `/*${text}*/`,
      JSON.stringify(text),
      ...[
        "import * as other from '@better-effect/core';",
        "import { promises } from 'node:fs';",
        'function local(network: number) { return network; }',
        'function nested() { { var database = 2; } }',
        'namespace N { export enum network { X } }',
        'export type T = typeof network | undefined;',
        'interface Derived extends Policy {}',
        'class PolicyClass implements Policy {}',
        "const value = network['times'];",
        'export { network as other };',
        'void network; new network(); network = database;',
        'const local = network; consume(local);',
        'const extra = [];',
      ].map((line) => `${text}\n${line}`),
    ];
    for (const candidate of alternatives) {
      expect(candidate).not.toBe(text);
      world.files.set(target, candidate);
      expect(await valueOfOp(upgrade(settings('packages'), world.ports))).toBe(0);
      expect(dependenciesOf(worldJSON(world, 'package.json')), candidate).toStrictEqual({});
      expect(world.files.get(target)).toBe(candidate);
    }
    world.files.set(target, text.replace('export const', 'export/**/const'));
    expect(await valueOfOp(upgrade(settings('packages'), world.ports))).toBe(0);
    expect(dependenciesOf(worldJSON(world, 'package.json'))['@better-effect/core']).toBe(
      RELEASE_VERSIONS['@better-effect/core'],
    );
  });

  it('[POL311-30] [regression] a driver recipe of init and the policies file are each written once', async () => {
    for (const path of [APP, LIBRARY]) {
      const world = driverProject(path);
      const options = settings('packages');
      const stages = { ...options.stages, generate: DEFAULT_STAGES.generate };
      expect(await valueOfOp(upgrade({ ...options, stages }, world.ports))).toBe(0);
      const target = `${CWD}/${path}`;
      const recipes = recipePaths(path);
      const imported = path === LIBRARY ? './policies.ts' : '../src/policies.ts';
      expect(world.files.get(target) ?? '').toContain('export const database');
      expect(world.files.get(`${CWD}/${recipes[1] ?? ''}`)).toContain(
        `import { database } from '${imported}';`,
      );
      for (const file of [path, ...recipes]) {
        const full = `${CWD}/${file}`;
        expect(world.writes.filter((written) => written === full)).toStrictEqual([full]);
      }
      expect(record(world).notes).toContain(`init: policies = ${path} (written)`);
      const report = worldJSON(world, 'be-migration/report.json');
      expect(report).toHaveProperty('generated.policies', path);
      expect(report).toHaveProperty('generated.airlocks', recipes);
    }
  });

  it('[POL311-31] [regression] a stop before the policies write keeps the recipe, and the next run adds the file', async () => {
    for (const path of [APP, LIBRARY]) {
      const world = driverProject(path);
      const target = `${CWD}/${path}`;
      const recipe = `${CWD}/${recipePaths(path)[1] ?? ''}`;
      const fs = {
        ...world.ports.fs,
        writeText: async (file: string, text: string) =>
          file === target
            ? Promise.reject(new Error('disk full'))
            : world.ports.fs.writeText(file, text),
      };
      expect(await valueOfOp(upgrade(settings('packages'), { ...world.ports, fs }))).not.toBe(0);
      expect(record(world).notes.join('\n')).toContain('disk full');
      expect(world.files.has(target)).toBe(false);
      const bytes = world.files.get(recipe);
      expect(bytes).toContain('export const pg');
      expect(await valueOfOp(upgrade(settings('packages'), world.ports))).toBe(0);
      expect(world.files.get(recipe)).toBe(bytes);
      expect(world.writes.filter((file) => file === recipe)).toStrictEqual([recipe]);
      expect(world.files.get(target) ?? '').toContain('export const database');
      expect(world.writes.filter((file) => file === target)).toStrictEqual([target]);
      expect(record(world).notes).toContain(`init: policies = ${path} (written)`);
      const report = worldJSON(world, 'be-migration/report.json');
      expect(report).toHaveProperty('generated.policies', path);
      expect(report).toHaveProperty('generated.airlocks', recipePaths(path));
    }
  });
});
