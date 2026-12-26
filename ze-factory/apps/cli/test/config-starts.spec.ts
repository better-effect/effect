import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function foundOf(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

describe('config keys leanPnpm, dropEmptyHooks and skipMatchedInstall: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key gives no field, a boolean is kept, any other value names its key, and the file of the repository turns all of them on (CFLP-01 to CFLP-03)', () => {
  it('[CFLP-01] a missing key gives no field and a boolean is kept (valid)', () => {
    const none = foundOf({});
    expect(none.kind === 'ok' ? Object.keys(none.value) : []).not.toContain('leanPnpm');
    expect(none.kind === 'ok' ? Object.keys(none.value) : []).not.toContain('dropEmptyHooks');
    expect(none.kind === 'ok' ? Object.keys(none.value) : []).not.toContain('skipMatchedInstall');
    for (const on of [true, false]) {
      const found = foundOf({ leanPnpm: on, dropEmptyHooks: on, skipMatchedInstall: on });
      expect(found.kind === 'ok' ? found.value : undefined).toMatchObject({
        leanPnpm: on,
        dropEmptyHooks: on,
        skipMatchedInstall: on,
      });
    }
  });

  it('[CFLP-02] a value that is no boolean names its key (invalid, exceptional)', () => {
    for (const value of ['yes', 1, null, {}]) {
      const found = foundOf({ leanPnpm: value, dropEmptyHooks: value, skipMatchedInstall: value });
      expect(found.kind === 'failure' ? found.error.message : undefined).toBe(
        'the config file has no valid leanPnpm, dropEmptyHooks, skipMatchedInstall',
      );
    }
  });

  it('[CFLP-03] the config file of the repository turns all of them on (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value : undefined).toMatchObject({
      leanPnpm: true,
      dropEmptyHooks: true,
      skipMatchedInstall: true,
    });
  });
});
