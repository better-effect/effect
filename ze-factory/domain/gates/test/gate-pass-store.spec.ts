import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { decodePasses, encodePasses } from '../src/gate-pass.ts';
import type { GatePass } from '../src/gate-pass.ts';
import { gatePassStore } from '../src/gate-pass-store.ts';
import { NOW, PASS_FILE, passDisk } from './support/gate-bench.ts';

function passOf(head: string): GatePass {
  return {
    gate: 'preflight',
    config: 'c',
    head,
    base: 'b',
    runner: 'r',
    passedAt: NOW,
    issue: 1,
    runId: 'run-1',
  };
}

describe('gate pass store: unit tests generated from this BDD description: Given a file port and a pass file, When passes are read and saved, Then a save writes a temp file and renames it, each save adds to what the file holds, and a file that cannot be read or written means no passes and no error', () => {
  it('[GPST-01] a save writes a temp file next to the pass file, renames it, and keeps the earlier passes (valid)', async () => {
    const disk = passDisk({ [PASS_FILE]: encodePasses([passOf('h1')]) });
    const store = gatePassStore(disk.port, PASS_FILE);
    expect(await run(store.save(passOf('h2'), NOW))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(disk.writes).toStrictEqual([`${PASS_FILE}.1.tmp`]);
    expect(disk.renames).toStrictEqual([[`${PASS_FILE}.1.tmp`, PASS_FILE]]);
    expect(decodePasses(disk.files.get(PASS_FILE)).map((pass) => pass.head)).toStrictEqual([
      'h1',
      'h2',
    ]);
    expect([...disk.files.keys()]).toStrictEqual([PASS_FILE]);
    const read = await run(store.read());
    expect(read.kind === 'ok' ? read.value.map((pass) => pass.head) : []).toStrictEqual([
      'h1',
      'h2',
    ]);
  });

  it('[GPST-02] a missing file reads as no passes and the first save creates it (valid)', async () => {
    const disk = passDisk();
    const store = gatePassStore(disk.port, PASS_FILE);
    expect(await run(store.read())).toStrictEqual({ kind: 'ok', value: [] });
    await run(store.save(passOf('h1'), NOW));
    expect(decodePasses(disk.files.get(PASS_FILE))).toStrictEqual([passOf('h1')]);
  });

  it('[GPST-03] a file that cannot be read reads as no passes without an error (exceptional)', async () => {
    const disk = passDisk({ [PASS_FILE]: encodePasses([passOf('h1')]) });
    disk.broken.read = true;
    expect(await run(gatePassStore(disk.port, PASS_FILE).read())).toStrictEqual({
      kind: 'ok',
      value: [],
    });
  });

  it('[GPST-04] a write that fails leaves the file as it was and no rename runs, and a rename that fails gives no error and leaves no temp file (exceptional)', async () => {
    const before = encodePasses([passOf('h1')]);
    const unwritable = passDisk({ [PASS_FILE]: before });
    unwritable.broken.write = true;
    const store = gatePassStore(unwritable.port, PASS_FILE);
    expect(await run(store.save(passOf('h2'), NOW))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(unwritable.files.get(PASS_FILE)).toBe(before);
    expect(unwritable.renames).toStrictEqual([]);
    const unrenamable = passDisk({ [PASS_FILE]: before });
    unrenamable.broken.rename = true;
    expect(
      await run(gatePassStore(unrenamable.port, PASS_FILE).save(passOf('h2'), NOW)),
    ).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect([...unrenamable.files.keys()]).toStrictEqual([PASS_FILE]);
    expect(unrenamable.files.get(PASS_FILE)).toBe(before);
  });

  it('[GPST-05] two saves in a row use two temp names (invalid)', async () => {
    const disk = passDisk();
    const store = gatePassStore(disk.port, PASS_FILE);
    await run(store.save(passOf('h1'), NOW));
    await run(store.save(passOf('h2'), NOW));
    expect(disk.writes).toStrictEqual([`${PASS_FILE}.1.tmp`, `${PASS_FILE}.2.tmp`]);
  });
});
