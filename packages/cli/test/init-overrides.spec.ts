import { describe, expect, it } from '@rstest/core';
import { INIT_OVERRIDE_KEY, readInitOverrides } from '../src/init/overrides.ts';
import { valueOfOp } from './support/op-value.ts';
import { runInit } from '../src/init/stage.ts';
import type { InitResult } from '../src/init/stage.ts';
import { at, fakeWorld } from './support/fake-ports.ts';

const ROOT = '/work/app';
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;

const manifestWith = (init: unknown): Readonly<Record<string, unknown>> => ({
  [INIT_OVERRIDE_KEY]: { init },
});

async function runWith(init: unknown, marker: string): Promise<InitResult> {
  const world = fakeWorld({
    files: {
      [at(ROOT, 'package.json')]: JSON.stringify(manifestWith(init)),
      [at(ROOT, marker)]: '{}',
    },
  });
  return valueOfOp(runInit(ROOT, world.ports, STYLE));
}

describe('[init-overrides] a valid override', () => {
  it('[IN-15] a valid layout override wins over the detection', async () => {
    const { detections } = await runWith({ layout: 'single-app' }, 'nx.json');
    expect(detections.find((found) => found.id === 'layout')).toMatchObject({
      value: 'single-app',
      source: 'override',
    });
  });

  it('[IN-16] the line for an override names the key and what was detected', async () => {
    const { lines } = await runWith({ layout: 'single-app' }, 'nx.json');
    expect(lines).toContain(
      'init: layout = single-app (override from package.json "better-effect".init.layout; detected monorepo from nx.json)',
    );
  });

  it('[IN-28] an override of platform none or react none is accepted and prints as not detected', async () => {
    const init = { platform: 'none', react: 'none' };
    expect(readInitOverrides(manifestWith(init))).toStrictEqual({ overrides: init, problems: [] });
    const { lines } = await runWith(init, 'fastly.toml');
    const text = lines.join('\n');
    expect(text).toContain(
      'init: platform = not detected (override from package.json "better-effect".init.platform',
    );
    expect(text).toContain(
      'init: react = not detected (override from package.json "better-effect".init.react',
    );
  });
});

describe('[init-overrides] an invalid override', () => {
  it('[IN-17] an unknown key is ignored and reported with the allowed keys', () => {
    const { overrides, problems } = readInitOverrides(manifestWith({ layuot: 'monorepo' }));
    expect(overrides).toStrictEqual({});
    expect(problems).toHaveLength(1);
    for (const word of ['layuot', 'layout', 'platform', 'react']) {
      expect(problems[0]).toContain(word);
    }
  });

  it('[IN-18] a value outside the set is ignored and reported with the allowed values', () => {
    const { overrides, problems } = readInitOverrides(manifestWith({ layout: 'mono' }));
    expect(overrides).toStrictEqual({});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      'ignored "better-effect".init.layout = "mono": allowed values are monorepo, single-app',
    );
    expect(readInitOverrides(manifestWith({ react: 3 })).overrides).toStrictEqual({});
    expect(readInitOverrides(manifestWith({ react: 3 })).problems).toHaveLength(1);
  });

  it('[IN-19] a "better-effect" key that is not an object, or an init that is not an object, is ignored and reported', () => {
    const manifests = [
      { [INIT_OVERRIDE_KEY]: 'yes' },
      { [INIT_OVERRIDE_KEY]: null },
      manifestWith('monorepo'),
      manifestWith(['monorepo']),
    ];
    for (const manifest of manifests) {
      const { overrides, problems } = readInitOverrides(manifest);
      expect(overrides).toStrictEqual({});
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(INIT_OVERRIDE_KEY);
    }
  });

  it('[IN-29] a valid entry next to an invalid one is still applied', () => {
    const { overrides, problems } = readInitOverrides(
      manifestWith({ layout: 'single-app', platform: 'azure' }),
    );
    expect(overrides).toStrictEqual({ layout: 'single-app' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('allowed values are fastly, akamai, none');
  });

  it('[IN-32] a manifest with no override gives no override and no problem', () => {
    for (const manifest of [{}, { name: 'app' }, { [INIT_OVERRIDE_KEY]: {} }]) {
      expect(readInitOverrides(manifest)).toStrictEqual({ overrides: {}, problems: [] });
    }
  });
});
