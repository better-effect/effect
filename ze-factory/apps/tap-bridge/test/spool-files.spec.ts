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
import type { FSWatcher, PathLike, WatchListener, WatchOptionsWithStringEncoding } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it, onTestFinished, rs } from '@rstest/core';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { linesFrom, writeSpoolFile } from '../src/airlocks/files.ts';
import type { Bell } from '../src/airlocks/files.ts';
import type { BridgeState } from '../src/model/types.ts';
import { spoolBell, spoolPort } from '../src/spool.ts';

type Watch = (
  folder: PathLike,
  options: WatchOptionsWithStringEncoding,
  listener: WatchListener<string>,
) => FSWatcher;

const heard = rs.hoisted((): string[] => []);

rs.mock('node:fs', () => {
  const actual = rs.requireActual<{ readonly watch: Watch }>('node:fs');
  const watch: Watch = (watchedFolder, options, listener) =>
    actual.watch(watchedFolder, options, (event, name) => {
      listener(event, name);
      heard.push(path.join(String(watchedFolder), String(name)));
    });
  const observed = { ...actual, watch };
  return { ...observed, default: observed };
});

const SESSION = '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab';
const LATE_MS = 30_000;
const QUIET_MS = 700;
const TRIES = 30;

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

async function delivered(file: string, change: () => void): Promise<boolean> {
  const since = heard.length;
  for (let tries = 0; tries < TRIES; tries += 1) {
    change();
    await DEFAULT_CLOCK.sleep(QUIET_MS);
    if (heard.includes(file, since)) return true;
  }
  return false;
}

function writing(file: string): () => void {
  return () => {
    writeFileSync(file, '{}');
  };
}

async function watched(scenario: string): Promise<{ readonly spool: string; readonly bell: Bell }> {
  const spool = folder();
  const opened = await spoolBell(spool)({});
  ok(opened.kind === 'ok', `${scenario}: no bell`);
  const bell = opened.value;
  onTestFinished(bell.close);
  const probe = path.join(spool, 'probe.tmp');
  ok(
    await delivered(probe, writing(probe)),
    `${scenario}: the watch reported no write of probe.tmp`,
  );
  return { spool, bell };
}

describe('files of the spool', () => {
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
    const during = await watched('during');
    const live = path.join(during.spool, 'b.json');
    const waiting = rings(during.bell, LATE_MS);
    ok(await delivered(live, writing(live)), 'during: the watch reported no write of b.json');
    expect(await waiting).toBe(true);
    const removal = await watched('removal');
    const gone = path.join(removal.spool, 'a.json');
    ok(await delivered(gone, writing(gone)), 'removal: the watch reported no write of a.json');
    ok(await drained(removal.bell), 'removal: the bell is not quiet');
    const remove = (): void => {
      rmSync(gone, { force: true });
    };
    ok(await delivered(gone, remove), 'removal: the watch reported no removal of a.json');
    expect(await rings(removal.bell, QUIET_MS)).toBe(false);
    const earlier = await watched('earlier');
    const kept = path.join(earlier.spool, 'b.json');
    ok(await delivered(kept, writing(kept)), 'earlier: the watch reported no write of b.json');
    expect(await rings(earlier.bell, QUIET_MS)).toBe(true);
  }, 180_000);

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
