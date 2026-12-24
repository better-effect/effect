import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import type { JSONValue } from '@better-effect/zf-model';
import { answeringExec } from '@better-effect/zf-testkit';
import { ContributeExit } from '../src/main-wiring.ts';
import { loadCheck, noteEnd, noteFailure, TEXT_LIMIT } from '../src/start-failure.ts';
import type { FailureEvent } from '../src/start-failure.ts';

interface Noted {
  readonly name: string;
  readonly detail: Readonly<Record<string, JSONValue>>;
}

function notes(): { readonly event: FailureEvent; readonly seen: Noted[] } {
  const seen: Noted[] = [];
  return {
    seen,
    event: (name, detail) => {
      seen.push({ name, detail });
    },
  };
}

describe('start failure: unit tests generated from this BDD description: Given a runner that ends before or after go, When a check fails, a fault ends it or its code cannot be loaded, Then the event log holds the reason, and a good end, an end with no line or a long life writes nothing', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-start-failure-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[AD-STF-01] a failed start check gives the event with its code and its line (valid)', () => {
    const { event, seen } = notes();
    noteFailure(event, {
      kind: 'failure',
      error: new ContributeExit({ code: 1, line: 'contribute: main clone clean: ?? x' }),
    });
    expect(seen).toStrictEqual([
      { name: 'runner-failed', detail: { code: 1, line: 'contribute: main clone clean: ?? x' } },
    ]);
  });

  it('[AD-STF-02] an end with no line and a good end write nothing (invalid)', () => {
    const { event, seen } = notes();
    noteFailure(event, { kind: 'failure', error: new ContributeExit({ code: 75, line: '' }) });
    noteFailure(event, { kind: 'ok', value: 0 });
    expect(seen).toStrictEqual([]);
  });

  it('[AD-STF-03] a defect gives its message with no code, and a long text is cut (exceptional)', () => {
    const { event, seen } = notes();
    noteFailure(event, { kind: 'defect', defect: new Error('x'.repeat(TEXT_LIMIT + 5)) });
    expect(seen).toStrictEqual([
      { name: 'runner-failed', detail: { code: null, line: 'x'.repeat(TEXT_LIMIT) } },
    ]);
  });

  it('[AD-STF-04] an end of the loop with code 1 or 4 gives its reason and lines, and a stop, a self update or a hurry end gives nothing (valid, invalid)', () => {
    const { event, seen } = notes();
    noteEnd(event, { exit: 1, reason: 'error', lines: ['no limits file', 'fix it'] });
    for (const exit of [0, 75, 130]) noteEnd(event, { exit, reason: 'now', lines: ['a line'] });
    expect(seen).toStrictEqual([
      {
        name: 'runner-failed',
        detail: { code: 1, reason: 'error', line: 'no limits file\nfix it' },
      },
    ]);
  });

  it('[AD-STF-05] a real program that imports a missing file is loaded again with --help and its error text is kept (exceptional)', async () => {
    const { event, seen } = notes();
    const script = path.join(folder, 'main.mjs');
    writeFileSync(script, "import './gone.mjs';\n");
    const check = loadCheck({
      exec: execOf(process.env),
      entry: [process.execPath, script],
      event,
    });
    await run(check({ code: 1, signal: null, livedMs: 300 }));
    expect(seen.map((each) => each.name)).toStrictEqual(['runner-load-failed']);
    expect(JSON.stringify(seen[0]?.detail)).toContain('gone.mjs');
  });

  it('[AD-STF-06] code that loads writes nothing, and a long life, another code or no entry starts no program (valid, invalid)', async () => {
    const { event, seen } = notes();
    const exec = answeringExec({ code: 0 });
    const check = loadCheck({ exec, entry: ['node', 'main.ts'], event });
    await run(check({ code: 1, signal: null, livedMs: 300 }));
    expect(exec.calls.map((call) => call.args)).toStrictEqual([['main.ts', '--help']]);
    await run(check({ code: 1, signal: null, livedMs: 60_000 }));
    await run(check({ code: 4, signal: null, livedMs: 300 }));
    await run(loadCheck({ exec, entry: [], event })({ code: 1, signal: null, livedMs: 300 }));
    expect(exec.calls).toHaveLength(1);
    expect(seen).toStrictEqual([]);
  });

  it('[AD-STF-07] a load check that cannot run gives the text of its own error (exceptional)', async () => {
    const { event, seen } = notes();
    const exec = answeringExec({ error: 'timeout' });
    await run(
      loadCheck({ exec, entry: ['node', 'main.ts'], event })({
        code: 1,
        signal: null,
        livedMs: 300,
      }),
    );
    expect(seen).toStrictEqual([{ name: 'runner-load-failed', detail: { line: 'fake timeout' } }]);
  });
});
