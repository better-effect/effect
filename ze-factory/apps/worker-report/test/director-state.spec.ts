import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pid } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { readDirectorFiles } from '../src/airlocks/director-state.ts';
import type { DirectorFiles } from '../src/airlocks/director-state.ts';
import { directorHome } from '../src/director-rows.ts';

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function homeOf(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'worker-report-director-'));
  folders.push(folder);
  return folder;
}

function filesOf(home: string): DirectorFiles | undefined {
  const read = readDirectorFiles(home);
  return read.kind === 'ok' ? read.value : undefined;
}

async function endedPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', '']);
  const ended = new Promise<void>((resolve) => {
    child.on('close', () => {
      resolve();
    });
  });
  await ended;
  return child.pid ?? 0;
}

describe('director-state: unit tests generated from this BDD description: Given the files of the agent-director home, When the worker report reads them, Then it gets the text of the state, the pid of the lock and whether that pid lives, and a missing file, a bad lock or a missing home give undefined with no failure', () => {
  it('[WRDS-01] gives the text of state.json, the pid of director.lock and alive for the pid of this process', () => {
    const home = homeOf();
    writeFileSync(path.join(home, 'state.json'), '{"version":1}');
    writeFileSync(path.join(home, 'director.lock'), `${String(pid)}\n`);
    expect(filesOf(home)).toStrictEqual({
      state: '{"version":1}',
      lockPid: pid,
      lockAlive: true,
    });
  });

  it('[WRDS-02] takes the home from AGENT_DIRECTOR_HOME, and from the user home when it is not set', () => {
    expect(directorHome({ AGENT_DIRECTOR_HOME: '/x' })).toBe('/x');
    expect(directorHome({}).endsWith(path.join('.better-effect', 'agent-director'))).toBe(true);
  });

  it('[WRDS-03] a lock text that is no pid gives no pid and not alive', () => {
    const home = homeOf();
    writeFileSync(path.join(home, 'director.lock'), 'abc');
    expect(filesOf(home)).toStrictEqual({ state: undefined, lockPid: undefined, lockAlive: false });
  });

  it('[WRDS-04] the pid of a process that ended is not alive', async () => {
    const home = homeOf();
    const ended = await endedPid();
    writeFileSync(path.join(home, 'director.lock'), String(ended));
    expect(filesOf(home)).toStrictEqual({ state: undefined, lockPid: ended, lockAlive: false });
  });

  it('[WRDS-05] a missing home is no failure and gives undefined for each file', () => {
    expect(filesOf(path.join(homeOf(), 'none'))).toStrictEqual({
      state: undefined,
      lockPid: undefined,
      lockAlive: false,
    });
  });
});
