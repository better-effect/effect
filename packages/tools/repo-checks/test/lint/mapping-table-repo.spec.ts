import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { KNOWN_NAMES, MODULE_FATES } from '../../../../lint/src/mapping.ts';
import { BUNDLES, BUNDLES_DIR, REPO_ROOT } from '../../../../lint/test/support/mapping-fixtures.ts';

const SPECS_DIR = resolve(REPO_ROOT, 'docs/specs');
const EXPECTED_MODULE_COUNT = 149;

const WAVE_A_CORE_NAMES: readonly string[] = [
  'DEFAULT_RELEASE_DEADLINE_MS',
  'NamedError',
  'TimeoutLimitError',
  'airlock',
  'all',
  'allSettled',
  'any',
  'asResult',
  'err',
  'map',
  'mapError',
  'ok',
  'op',
  'orElse',
  'provide',
  'race',
  'recover',
  'resource',
  'run',
  'settle',
  'shield',
  'tap',
  'timeout',
];

const WAVE_B_CORE_NAMES: readonly string[] = ['causeOf', 'idempotent', 'panic', 'scope'];

const OTHER_PACKAGE_NAMES: ReadonlySet<string> = new Set([
  'retry',
  'exponential',
  'repeat',
  'memo',
  'wire',
  'WireErrors',
  'lazy',
]);

function readText(...segments: readonly string[]): string {
  return readFileSync(resolve(SPECS_DIR, ...segments), 'utf8');
}

function bundleModules(): ReadonlySet<string> {
  const modules = new Set<string>();
  for (const file of BUNDLES) {
    for (const line of readFileSync(resolve(BUNDLES_DIR, file), 'utf8').split('\n')) {
      const match = /^# packages\/effect\/(\S+) → better-effect/.exec(line);
      if (match?.[1] !== undefined) {
        modules.add(match[1]);
      }
    }
  }
  return modules;
}

function coreNames(): ReadonlySet<string> {
  const names = new Set<string>();
  for (const line of readText('api-sources', 'core.d.ts').split('\n')) {
    const match = /^export (?:declare (?:function|const|class)|type|interface) (\w+)/.exec(line);
    if (match?.[1] !== undefined) {
      names.add(match[1]);
    }
  }
  return names;
}

describe('mapping table', () => {
  it('[mapping] every MODULE_FATES module appears as a bundle heading, and every heading has a fate', () => {
    const headings = bundleModules();
    expect(headings.size).toBe(EXPECTED_MODULE_COUNT);
    const fates = new Set(MODULE_FATES.map((fate) => fate.module));
    expect(fates.size).toBe(MODULE_FATES.length);
    for (const module of headings) {
      expect(fates.has(module), `no fate for ${module}`).toBe(true);
    }
    for (const module of fates) {
      expect(headings.has(module), `unknown module ${module}`).toBe(true);
    }
  });

  it('[mapping] KNOWN_NAMES matches the public surface', () => {
    expect(KNOWN_NAMES.length).toBeGreaterThan(0);
    const core = new Set([...coreNames(), ...WAVE_A_CORE_NAMES, ...WAVE_B_CORE_NAMES]);
    for (const entry of KNOWN_NAMES.filter((found) => found.from === '@better-effect/core')) {
      expect(core.has(entry.name), `core does not export ${entry.name}`).toBe(true);
    }
    const elsewhere = KNOWN_NAMES.filter(
      (found) => found.from !== '@better-effect/core' && found.from !== '@better-effect/test',
    );
    for (const entry of elsewhere) {
      expect(OTHER_PACKAGE_NAMES.has(entry.name), `${entry.from} ${entry.name}`).toBe(true);
    }
  });
});
