import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { keptFor } from '../src/kept.ts';
import { newMemory } from '../src/loop-context.ts';
import {
  changedKeys,
  changeKindOf,
  IN_PLACE_KEYS,
  outOfPlaceKeysIn,
  startKeysIn,
} from '../src/reload-kinds.ts';

const CONFIG = sampleConfig();
const CONFIG_PATH = 'ze-factory/config/ze-factory.json';

const kindOf = (path: string) => changeKindOf(CONFIG, CONFIG_PATH, path);

describe('kinds of a change: unit tests generated from this BDD description: Given a changed watched path or two configs, When the runner sorts them, Then a page and the config need no restart, each other path is code, a key that a start reads is named, and the memory of the steps is one for each loop', () => {
  it('[ADHK-01] the limits, the markers, a table and a route file are pages, and the config file is the config (valid)', () => {
    const pages = [CONFIG.limitsFile, CONFIG.markersFile, ...CONFIG.transitionFiles];
    expect([...pages, ...CONFIG.routeFiles].map(kindOf)).toStrictEqual(
      [...pages, ...CONFIG.routeFiles].map(() => 'pages'),
    );
    expect(kindOf(CONFIG_PATH)).toBe('config');
  });

  it('[ADHK-02] a source file, the models file, the repository file and an unknown path are code (valid)', () => {
    for (const path of ['ze-factory/a.ts', CONFIG.modelsFile, CONFIG.repositoryFile, 'x']) {
      expect(kindOf(path)).toBe('code');
    }
  });

  it('[ADHK-03] an equal config has no changed key, and an added, a removed and a nested change are each named (valid)', () => {
    expect(changedKeys(CONFIG, structuredClone(CONFIG))).toStrictEqual([]);
    const flow = { maxOpenPrs: 3, softOpenPrs: 0, planBuffer: 0 };
    const next = { ...CONFIG, disk: { minFreeGb: 999 }, flow };
    expect(changedKeys(CONFIG, next)).toStrictEqual(['disk', 'flow']);
    expect(changedKeys(next, CONFIG)).toStrictEqual(['disk', 'flow']);
  });

  it('[ADHK-04] only the keys that a start reads ask for a restart (invalid)', () => {
    expect(
      startKeysIn(['disk', 'finish', 'heavyQueue', 'jobs', 'base', 'tracker', 'nonsense']),
    ).toStrictEqual(['finish', 'heavyQueue', 'jobs', 'tracker']);
  });

  it('[ADHK-05] the kept memory is made once for one loop and again for another loop (exceptional)', () => {
    const kept = keptFor(() => new Set<string>());
    const first = newMemory();
    expect(kept(first)).toBe(kept(first));
    expect(kept(newMemory())).not.toBe(kept(first));
  });

  it('[ADHK-06] in place are only value keys: a key of a file, a folder or a command, a key that a start reads and an unknown key need a new start, and the key start itself is in place (valid, invalid, exceptional)', () => {
    expect(outOfPlaceKeysIn(['flow', 'intake', 'start'])).toStrictEqual([]);
    const checks = ['claimChecks', 'planRunOnRecord', 'publishPlanProof', 'verdictForm'];
    expect(outOfPlaceKeysIn(checks)).toStrictEqual([]);
    const others = ['cleanRoom', 'preflight', 'limitsFile', 'generators', 'nonsense'];
    expect(outOfPlaceKeysIn(['disk', ...others])).toStrictEqual(others);
    expect(startKeysIn(IN_PLACE_KEYS)).toStrictEqual(['start']);
  });

  it('[ADHK-08] a change of the key claims asks for a restart, because the start picks the path of the claim refs (valid)', () => {
    expect(startKeysIn(['claims', 'disk'])).toStrictEqual(['claims']);
    expect(outOfPlaceKeysIn(['claims', 'disk'])).toStrictEqual(['claims']);
  });

  it('[ADHK-07] a change of the key decide asks for a restart, because the start reads the rule of the quorum into the policy of the vendors (invalid)', () => {
    expect(startKeysIn(['decide', 'flow'])).toStrictEqual(['decide']);
    expect(outOfPlaceKeysIn(['decide', 'flow'])).toStrictEqual(['decide']);
  });

  it('[ADHK-09] a change of the key otel or gauges asks for a restart, because the start puts the hook and the timer in once (valid)', () => {
    expect(startKeysIn(['disk', 'gauges', 'otel'])).toStrictEqual(['gauges', 'otel']);
    expect(outOfPlaceKeysIn(['disk', 'gauges', 'otel'])).toStrictEqual(['gauges', 'otel']);
  });
});
