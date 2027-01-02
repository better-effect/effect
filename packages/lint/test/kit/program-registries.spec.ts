import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { isFunction } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { createProgramRegistries } from '../../src/kit/program-registries.ts';
import type { Registry } from '../../src/kit/program-registry.ts';

type Collector = (options: {
  readonly type: 'major';
  readonly execution: 'async';
}) => Promise<void>;

const isCollector = (value: unknown): value is Collector => isFunction(value);

async function collectGarbage(): Promise<void> {
  setFlagsFromString('--expose-gc');
  const collector: unknown = runInNewContext('gc');
  for (let round = 0; round < 3; round += 1) {
    if (isCollector(collector)) await collector({ type: 'major', execution: 'async' });
  }
}

describe('createProgramRegistries', () => {
  it('[PG-07] one program always gets the same registry', () => {
    const registries = createProgramRegistries<string>();
    const program = {};
    expect(registries.forProgram(program)).toBe(registries.forProgram(program));
  });

  it('[PG-08] two programs get registries that share nothing', () => {
    const registries = createProgramRegistries<string>();
    const first = registries.forProgram({});
    const second = registries.forProgram({});
    first.replaceFile('k', 'a.ts', ['x']);
    expect(second.others('k', 'b.ts')).toStrictEqual([]);
    expect(first.others('k', 'b.ts')).toStrictEqual([{ file: 'a.ts', value: 'x' }]);
  });

  it('[PG-09] no program gets one shared registry per store, and a second store has its own', () => {
    const registries = createProgramRegistries<string>();
    expect(registries.forProgram(undefined)).toBe(registries.forProgram(undefined));
    registries.forProgram(undefined).replaceFile('k', 'a.ts', ['x']);
    expect(
      createProgramRegistries<string>().forProgram(undefined).others('k', 'b.ts'),
    ).toStrictEqual([]);
  });

  it('[PG-10] the registries of dropped programs are collected, 50 builds leave only the live ones', async () => {
    const registries = createProgramRegistries<string>();
    const watched: WeakRef<Registry<string>>[] = [];
    const live: object[] = [];
    for (let build = 0; build < 50; build += 1) {
      const program = {};
      const registry = registries.forProgram(program);
      registry.replaceFile('k', `file-${String(build)}.ts`, ['x']);
      watched.push(new WeakRef(registry));
      if (build >= 48) live.push(program);
    }
    await collectGarbage();
    const retained = watched.filter((ref) => ref.deref() !== undefined).length;
    expect(retained).toBeLessThanOrEqual(live.length);
    expect(live).toHaveLength(2);
  });
});
