import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, panic } from '@better-effect/kernel';
import { STAT_EVERY_MS, watchFile } from '../src/airlocks/file-watch.ts';

const LIMIT_MS = 3500;
const QUIET_MS = 2 * STAT_EVERY_MS;

async function until(condition: () => boolean): Promise<boolean> {
  const end = DEFAULT_CLOCK.now() + LIMIT_MS;
  while (!condition() && DEFAULT_CLOCK.now() < end) await DEFAULT_CLOCK.sleep(10);
  return condition();
}

describe('file watch: unit tests generated from this BDD description: Given a folder, When the named file lands by a rename, Then onChange is called (FWA-01); When another file changes or the watch is closed, Then onChange is not called (FWA-02, FWA-03); When the folder is missing, Then nothing throws and the file is seen when it comes (FWA-04)', () => {
  let folder = '';

  beforeEach(() => {
    folder = path.join(mkdtempSync(path.join(tmpdir(), 'zf-watch-')), 'run');
    mkdirSync(folder);
  });

  afterEach(() => {
    rmSync(path.dirname(folder), { recursive: true, force: true });
  });

  function rig(dir = folder) {
    const seen = { changes: 0 };
    const opened = watchFile({
      dir,
      name: 'result.json',
      onChange: () => {
        seen.changes += 1;
      },
    });
    if (opened.kind !== 'ok') return panic(new Error('the watch did not start'));
    return { seen, watch: opened.value };
  }

  it('[FWA-01] a rename to the watched name is seen (valid)', async () => {
    const { seen, watch } = rig();
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    writeFileSync(path.join(folder, 'result.json.tmp'), '{}');
    renameSync(path.join(folder, 'result.json.tmp'), path.join(folder, 'result.json'));
    expect(await until(() => seen.changes > 0)).toBe(true);
    watch.close();
  });

  it('[FWA-02] a change of another file is not told (invalid)', async () => {
    const { seen, watch } = rig();
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    const before = seen.changes;
    writeFileSync(path.join(folder, 'transcript.txt'), 'x');
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    watch.close();
    expect(seen.changes).toBe(before);
  });

  it('[FWA-03] a closed watch tells nothing, and a second close is harmless (valid)', async () => {
    const { seen, watch } = rig();
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    watch.close();
    watch.close();
    const before = seen.changes;
    writeFileSync(path.join(folder, 'result.json'), '{}');
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    expect(seen.changes).toBe(before);
  });

  it('[FWA-04] a missing folder throws nothing, and the file is seen when the folder comes (exceptional)', async () => {
    const late = path.join(folder, 'none');
    const { seen, watch } = rig(late);
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    const before = seen.changes;
    mkdirSync(late);
    writeFileSync(path.join(late, 'result.json'), '{}');
    expect(await until(() => seen.changes > before)).toBe(true);
    watch.close();
  });
});
