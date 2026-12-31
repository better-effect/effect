import { describe, expect, it } from '@rstest/core';
import { GENERATED_NAMES, MAPPING } from '../src/mapping.ts';
import { entryOf } from './support/mapping-fixtures.ts';

describe('[mapping T-1191] generated helpers are introduced by their rows', () => {
  it('[mapping-introduces-generated] every generated name is introduced by at least one row', () => {
    expect(GENERATED_NAMES.length).toBeGreaterThan(0);
    for (const generated of GENERATED_NAMES) {
      const owners = MAPPING.filter((entry) => entry.introduces.includes(generated.name));
      expect(owners.length, generated.name).toBeGreaterThan(0);
    }
  });

  it('[mapping-introduces-generated] the rows whose fixer emits a generated helper list it', () => {
    for (const member of ['make', 'layer']) {
      const { introduces } = entryOf('Logger', member);
      expect(introduces, member).toContain('consoleLogger');
      expect(introduces, member).toContain('MigratedLogger');
    }
    expect(entryOf('Effect', 'flip').introduces).toStrictEqual(['asResult', 'flip']);
    for (const member of ['tryPromise', 'try']) {
      const { introduces } = entryOf('Effect', member);
      expect(introduces, member).toContain('UnknownFailure');
      expect(introduces, member).toContain('airlock');
    }
    for (const member of ['millis', 'seconds', 'minutes']) {
      expect(entryOf('Duration', member).introduces, member).toContain('parseDurationMs');
    }
  });

  it('[mapping-introduces-generated] a row that emits no generated helper introduces none', () => {
    const generated = new Set(GENERATED_NAMES.map((entry) => entry.name));
    for (const [module, member] of [
      ['Effect', 'runPromise'],
      ['Effect', 'timeout'],
      ['Effect', 'promise'],
      ['Duration', 'zero'],
    ] as const) {
      const hits = entryOf(module, member).introduces.filter((name) => generated.has(name));
      expect(hits, `${module}.${member}`).toStrictEqual([]);
    }
  });

  it('[mapping-introduces-generated] the lint package no longer exports a second GENERATES list', async () => {
    const entry: Readonly<Record<string, unknown>> = await import('../src/lint.plugin.ts');
    expect(Object.keys(entry)).not.toContain('GENERATES');
  });
});
