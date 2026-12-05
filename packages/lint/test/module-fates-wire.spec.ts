import { describe, expect, it } from '@rstest/core';
import { MAPPING, MODULE_FATES } from '../src/mapping.ts';
import { moduleFate } from '../src/rules/migrate-imports/support.ts';

const RETIRED_IDIOM = 'lazy(() => wire';

const TARGET =
  '`@better-effect/wire` `wire({…}, { retryFailedBuild: false })` at module level, built on first run and kept (DL-32, SP-14, DV-34)';

describe('the ManagedRuntime module fate', () => {
  it('[MF-01] the ManagedRuntime fate names a module-level wire that does not retry a failed build', () => {
    expect(MODULE_FATES.find((fate) => fate.module === 'ManagedRuntime')).toEqual({
      module: 'ManagedRuntime',
      disposition: 'package',
      target: TARGET,
      anchor: 'runtime-lazy',
      source: 'C10:76',
    });
  });

  it('[MF-02] no module fate and no mapping replacement writes a wire call inside a lazy thunk', () => {
    const fates = MODULE_FATES.filter((fate) => fate.target.includes(RETIRED_IDIOM)).map(
      (fate) => fate.module,
    );
    const entries = MAPPING.filter(
      (entry) => entry.replacement.includes(RETIRED_IDIOM) || entry.target.includes(RETIRED_IDIOM),
    ).map((entry) => entry.key);
    expect([...fates, ...entries]).toEqual([]);
  });

  it('[MF-03] the import report for ManagedRuntime prints the package disposition and the new target', () => {
    expect(moduleFate('ManagedRuntime')).toBe(`package: ${TARGET}`);
  });
});
