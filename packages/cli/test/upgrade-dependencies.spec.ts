import { describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import { upgrade } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp, valuedOp } from './support/op-value.ts';
import { BASE, CWD, FILES, fakes, world } from './support/upgrade-fakes.ts';
import { dependenciesOf, removedNamesOf, worldJSON } from './support/upgrade-records.ts';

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
});
