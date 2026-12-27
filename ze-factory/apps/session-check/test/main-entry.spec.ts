import { spawn } from 'node:child_process';
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { afterEach, describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { RUN_FILES, sessionCheckFiles } from '@better-effect/zf-model';
import type { SessionCheckVerdict } from '@better-effect/zf-model';

const MAIN = path.join(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const FIRST = sessionCheckFiles(1);
const POLL_MS = 20;
const WAIT_MS = 30_000;
const CASE_MS = 60_000;

interface Ended {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface Started {
  readonly child: ChildProcess;
  readonly folder: string;
  readonly ended: Promise<Ended>;
}

interface Answer {
  readonly verdict: SessionCheckVerdict;
  readonly text: string;
  readonly log: string | null;
}

const folders: string[] = [];
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function started(): Started {
  const folder = mkdtempSync(path.join(tmpdir(), 'session-check-entry-'));
  folders.push(folder);
  writeFileSync(path.join(folder, RUN_FILES.order), '{}');
  const child = spawn(execPath, [SOURCE_CONDITION, MAIN, 'lint', 'cache'], {
    cwd: folder,
    env: { PATH: path.dirname(execPath), HOME: folder },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  return { child, folder, ended: endedOf(child) };
}

async function endedOf(child: ChildProcessByStdio<null, Readable, Readable>): Promise<Ended> {
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'close'),
  ]);
  return { status: child.exitCode, stdout, stderr };
}

async function requested(folder: string): Promise<boolean> {
  const request = path.join(folder, FIRST.request);
  for (let waited = 0; waited < WAIT_MS; waited += POLL_MS) {
    if (existsSync(request)) return true;
    await DEFAULT_CLOCK.sleep(POLL_MS);
  }
  return existsSync(request);
}

async function answered(answer: Answer): Promise<Ended> {
  const { folder, ended } = started();
  expect(await requested(folder)).toBe(true);
  writeFileSync(path.join(folder, FIRST.result), JSON.stringify({ check: 1, ...answer }));
  return ended;
}

describe('session-check entry', () => {
  it(
    '[SCM-01] [regression] each verdict ends the process with its own code and one text on stdout',
    async () => {
      const ends = await Promise.all([
        answered({ verdict: 'pass', text: 'no finding', log: null }),
        answered({ verdict: 'fail', text: 'exit code 1', log: '/r/x.log' }),
        answered({ verdict: 'refused', text: 'no such project', log: null }),
        answered({ verdict: 'busy', text: 'all places are taken', log: null }),
        answered({ verdict: 'not-run', text: 'the run is over', log: null }),
        answered({ verdict: 'time-limit', text: 'stopped at the limit', log: null }),
      ]);
      expect(ends).toStrictEqual([
        { status: 0, stdout: 'session-check: pass: no finding\n', stderr: '' },
        { status: 1, stdout: 'session-check: fail: exit code 1\nlog: /r/x.log\n', stderr: '' },
        { status: 64, stdout: 'session-check: refused: no such project\n', stderr: '' },
        { status: 75, stdout: 'session-check: busy: all places are taken\n', stderr: '' },
        { status: 75, stdout: 'session-check: not-run: the run is over\n', stderr: '' },
        { status: 124, stdout: 'session-check: time-limit: stopped at the limit\n', stderr: '' },
      ]);
    },
    CASE_MS,
  );

  it(
    '[SCM-02] [regression] a waiting check that gets SIGINT ends with 64 and the refused text',
    async () => {
      const { child, folder, ended } = started();
      expect(await requested(folder)).toBe(true);
      expect(child.kill('SIGINT')).toBe(true);
      expect(await ended).toStrictEqual({
        status: 64,
        stdout: 'session-check: refused: the run folder cannot be used\n',
        stderr: '',
      });
    },
    CASE_MS,
  );
});
