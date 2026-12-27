import { ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it, onTestFinished } from '@rstest/core';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { linesFrom, writeSpoolFile } from '../src/airlocks/files.ts';
import type { Bell } from '../src/airlocks/files.ts';
import type { BridgeState } from '../src/model/types.ts';
import { spoolBell, spoolPort } from '../src/spool.ts';

const SESSION = '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab';
const LATE_MS = 10_000;
const QUIET_MS = 700;
const TRIES = 10;

function folder(): string {
  return mkdtempSync(path.join(tmpdir(), 'chat-spool-'));
}

function said(text: string): string {
  return `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`;
}

async function rings(bell: Bell, ms: number): Promise<boolean> {
  let slept = false;
  async function sleep(): Promise<void> {
    await DEFAULT_CLOCK.sleep(ms);
    slept = true;
  }
  await bell.rest(sleep());
  return !slept;
}

async function drained(bell: Bell): Promise<boolean> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (!(await rings(bell, QUIET_MS))) return true;
  }
  return false;
}

async function watching(bell: Bell, probe: string): Promise<boolean> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    writeFileSync(probe, '{}');
    if (await rings(bell, QUIET_MS)) return drained(bell);
  }
  return false;
}

async function watched(spool = folder()): Promise<{ readonly spool: string; readonly bell: Bell }> {
  const opened = await spoolBell(spool)({});
  ok(opened.kind === 'ok', 'no bell');
  const bell = opened.value;
  onTestFinished(bell.close);
  ok(await watching(bell, path.join(spool, 'a.json')), 'the bell is not ready');
  return { spool, bell };
}

describe('files of the spool: unit tests generated from this BDD description: Given a transcript that grows and a folder of replies, When the bridge reads a turn, waits for a reply or the hook writes one, Then only the new bytes are read, a cut or replaced transcript is read whole, a new reply rings at once, and a missing file or folder is never an exception', () => {
  it('[SP-01] a read from an offset gives the whole new lines only, and keeps a half line for later (valid)', async () => {
    const file = path.join(folder(), 't.jsonl');
    writeFileSync(file, 'one\ntwo\nha');
    expect(await linesFrom(file, 0)({})).toEqual({
      kind: 'ok',
      value: { text: 'one\ntwo\n', start: 0, end: 8 },
    });
    appendFileSync(file, 'lf\n');
    expect(await linesFrom(file, 8)({})).toEqual({
      kind: 'ok',
      value: { text: 'half\n', start: 8, end: 13 },
    });
  });

  it('[SP-02] an offset past the end reads the whole file, a missing file is empty and a folder is a failure (invalid, exceptional)', async () => {
    const home = folder();
    const file = path.join(home, 't.jsonl');
    writeFileSync(file, 'new\n');
    expect(await linesFrom(file, 99)({})).toMatchObject({ value: { text: 'new\n', start: 0 } });
    expect(await linesFrom(path.join(home, 'none'), 5)({})).toMatchObject({
      value: { text: '', end: 0 },
    });
    expect((await linesFrom(home, 0)({})).kind).not.toBe('ok');
  });

  it('[SP-03] the next turn is read from the new bytes with the right line, and an unknown line reads the transcript whole (valid)', async () => {
    const spool = folder();
    const transcript = path.join(folder(), 's.jsonl');
    const port = spoolPort(spool);
    const turn = async (seen: BridgeState['seen']): Promise<unknown> => {
      writeFileSync(
        path.join(spool, 'a.json'),
        JSON.stringify({ session_id: SESSION, transcript_path: transcript }),
      );
      const listed = await port.list(seen);
      return listed.kind === 'ok' ? [listed.value[0]?.text, listed.value[0]?.next] : [];
    };
    writeFileSync(transcript, said('one') + said('two'));
    expect(await turn({ session: SESSION, line: 1 })).toEqual(['two', 2]);
    const old = readFileSync(transcript, 'utf8');
    writeFileSync(transcript, `${'x'.repeat(old.length - 1)}\n${said('three')}`);
    expect(await turn({ session: SESSION, line: 2 })).toEqual(['three', 3]);
    writeFileSync(transcript, said('one') + said('two') + said('three'));
    expect(await turn({ session: SESSION, line: 1 })).toEqual(['two\n\nthree', 3]);
  });

  it('[SP-04] a transcript that can not be read gives the reply of the hook and does not block the spool (exceptional)', async () => {
    const spool = folder();
    const transcript = path.join(folder(), 'folder.jsonl');
    mkdirSync(transcript);
    writeFileSync(
      path.join(spool, 'a.json'),
      JSON.stringify({
        session_id: SESSION,
        transcript_path: transcript,
        last_assistant_message: 'kept',
      }),
    );
    expect(await spoolPort(spool).list()).toEqual({
      kind: 'ok',
      value: [{ id: 'a.json', session: SESSION, text: 'kept' }],
    });
  });

  it('[SP-05] a new reply rings, also when it came before the wait, and a removed reply does not (valid, invalid)', async () => {
    const during = await watched();
    const waiting = rings(during.bell, LATE_MS);
    await DEFAULT_CLOCK.sleep(200);
    writeFileSync(path.join(during.spool, 'b.json'), '{}');
    expect(await waiting).toBe(true);
    const removal = await watched();
    rmSync(path.join(removal.spool, 'a.json'));
    expect(await rings(removal.bell, QUIET_MS)).toBe(false);
    const earlier = await watched();
    const witness = await watched(earlier.spool);
    ok(await drained(earlier.bell), 'the bell is not quiet');
    writeFileSync(path.join(earlier.spool, 'b.json'), '{}');
    ok(await rings(witness.bell, LATE_MS), 'the folder reported no write');
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    expect(await rings(earlier.bell, QUIET_MS)).toBe(true);
  }, 120_000);

  it('[SP-06] a bell of a missing folder is a failure, and the bridge then only polls (exceptional)', async () => {
    expect((await spoolBell(path.join(folder(), 'none'))({})).kind).toBe('failure');
  });

  it('[SP-07] a spool file is written whole for the owner only, and a missing folder is a failure (valid, exceptional)', async () => {
    const spool = folder();
    const file = path.join(spool, 'a.json');
    expect((await writeSpoolFile(file, '{}')({})).kind).toBe('ok');
    expect(readdirSync(spool)).toEqual(['a.json']);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect((await writeSpoolFile(path.join(spool, 'none', 'a.json'), '{}')({})).kind).toBe(
      'failure',
    );
  });

  it('[SP-08] the hook writes one slim file for a good input, nothing for a broken one, and always ends well (valid, invalid)', () => {
    const spool = folder();
    const hook = path.resolve(import.meta.dirname, '../src/hook-main.ts');
    const run = (input: string): number | null =>
      spawnSync(execPath, ['--conditions=@better-effect/source', hook, spool], { input }).status;
    expect(run('not json')).toBe(0);
    expect(readdirSync(spool)).toEqual([]);
    expect(run(JSON.stringify({ session_id: SESSION, tool_response: 'big' }))).toBe(0);
    const [name = ''] = readdirSync(spool);
    expect(existsSync(path.join(spool, name))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(spool, name), 'utf8'))).toEqual({
      session_id: SESSION,
    });
  });
});
