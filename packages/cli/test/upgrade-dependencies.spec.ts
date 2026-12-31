import { describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import { upgrade } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp, valuedOp } from './support/op-value.ts';
import { BASE, CWD, FILES, fakes, world } from './support/upgrade-fakes.ts';
import {
  dependenciesOf,
  fieldOf,
  record,
  removedNamesOf,
  worldJSON,
} from './support/upgrade-records.ts';

const ZOD_3_NOTE =
  'deps: zod ^3.x is kept, but the migrated schemas need zod ^4.1.0 (the peer range of `@better-effect/schema`); upgrade zod';

describe('[upgrade]', () => {
  it('[upgrade] deps keeps effect while a migrated source still imports it', async () => {
    const w = world();
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    expect(await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports))).toBe(0);
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBe('3.0.0');
    const report = worldJSON(w, 'be-migration/report.json');
    expect(removedNamesOf(report)).not.toContain('effect');
  });

  it('[upgrade] deps keeps effect for a subpath import left in a test file', async () => {
    const w = fakeWorld({
      files: {
        ...FILES,
        [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
        [`${CWD}/src/index.test.ts`]: "import { it } from 'effect/testing';\nit('x', () => {});\n",
      },
    });
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports));
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBe('3.0.0');
  });

  it('[upgrade] deps removes effect once no source imports it', async () => {
    const w = fakeWorld({
      files: { ...FILES, [`${CWD}/src/index.ts`]: 'export const x = 1;\n' },
    });
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    expect(await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports))).toBe(0);
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBeUndefined();
  });

  it('[ZP-518-3] [regression] upgrade keeps zod ^3.x and records one note about it', async () => {
    const w = fakeWorld({
      files: {
        ...FILES,
        [`${CWD}/package.json`]: JSON.stringify({
          name: 'app',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0', zod: '^3.x' },
        }),
        [`${CWD}/src/index.ts`]: "import * as z from 'zod/mini';\nexport const x = z.string();\n",
      },
    });
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    expect(await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports))).toBe(0);
    expect(dependenciesOf(worldJSON(w, 'package.json'))).toStrictEqual({
      '@better-effect/core': '0.1.0-alpha.0',
      zod: '^3.x',
    });
    const dependencies = fieldOf(worldJSON(w, 'be-migration/report.json'), 'dependencies');
    expect(fieldOf(dependencies, 'added')).toMatchObject([
      { name: '@better-effect/core', version: '0.1.0-alpha.0' },
    ]);
    expect(fieldOf(dependencies, 'removed')).toStrictEqual([{ name: 'effect', version: '3.0.0' }]);
    expect(record(w).notes.filter((note) => note.startsWith('deps: zod'))).toStrictEqual([
      ZOD_3_NOTE,
    ]);
  });
});
