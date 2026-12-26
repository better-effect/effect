import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rstest } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '@better-effect/zf-git';
import { execOf, liveExecGroups } from '@better-effect/zf-host-node';
import { DEFAULT_TUNING } from '@better-effect/zf-model';
import type { LogEvent } from '@better-effect/zf-ports';
import { trackerPort } from '@better-effect/zf-tracker-github';
import { gitNotes } from '../src/git-notes.ts';
import { trackerInputOf } from '../src/main-wiring.ts';

const CLAIMS = 'refs/heads/claim/*';
const REPOSITORY = 'octo/repo';
const TEST_MS = 60_000;

interface Silent {
  readonly server: Server;
  readonly sockets: Socket[];
  readonly closed: () => number;
}

function silentServer(): Silent {
  const sockets: Socket[] = [];
  let closed = 0;
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.resume();
    socket.on('error', () => undefined);
    socket.on('close', () => {
      closed += 1;
    });
  });
  return { server, sockets, closed: () => closed };
}

async function portOf(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address: AddressInfo | string | null = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
}

function logOf(events: LogEvent[]): { readonly event: (entry: LogEvent) => void } {
  return {
    event: (entry) => {
      events.push(entry);
    },
  };
}

describe('a remote that never answers: unit tests generated from this BDD description: Given a server that takes a connection and stays silent, When the runner lists the claim refs over the real git and the real exec, Then each try ends its git process and its connection, the event log names each timeout and each retry, and the claim refs of the tracker are a failed read (LRH-4976-1); Given the notes of the git port, When the loop has its own log, Then later notes go to that log (LRH-4976-2)', () => {
  let root = '';
  let silent: Silent = silentServer();
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-list-hang-')));
    silent = silentServer();
  });
  afterEach(() => {
    for (const socket of silent.sockets) socket.destroy();
    silent.server.close();
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[LRH-4976-1] each hung ls-remote is killed with its connection, is named in the event log, and leaves the claim refs unknown (exceptional)',
    async () => {
      const port = await portOf(silent.server);
      spawnSync('git', ['init', '-q', '-b', 'main', root]);
      const events: LogEvent[] = [];
      const env = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: root };
      const git = gitPort({
        mainClone: root,
        exec: execOf(env),
        env,
        network: { kind: 'url', url: `https://127.0.0.1:${String(port)}/x.git` },
        times: { ...DEFAULT_TUNING.git, listSeconds: 2, listTries: 2 },
        note: gitNotes(() => logOf(events)).note,
      });
      const { remoteRefs } = git;
      const tracker = trackerPort(
        trackerInputOf({ home: root, exec: execOf(env), remoteRefs }, REPOSITORY, []),
      );
      const read = await run(tracker.claimRefs());
      expect(read.kind === 'failure' ? read.error.class : read.kind).toBe('outage');
      expect(silent.sockets).toHaveLength(2);
      await rstest.waitFor(() => {
        expect(silent.closed()).toBe(2);
      });
      expect(liveExecGroups()).toBe(0);
      const detail = { ref: CLAIMS, tries: 2, limitMs: 2000 };
      expect(events).toStrictEqual([
        { event: 'ls-remote-timeout', detail: { ...detail, attempt: 1 } },
        { event: 'ls-remote-retry', detail: { ...detail, attempt: 2 } },
        { event: 'ls-remote-timeout', detail: { ...detail, attempt: 2 } },
      ]);
    },
    TEST_MS,
  );

  it('[LRH-4976-2] a note goes to the log of the start until the loop gives its own log (valid)', () => {
    const start: LogEvent[] = [];
    const loop: LogEvent[] = [];
    const notes = gitNotes(() => logOf(start));
    const detail = { ref: CLAIMS, attempt: 1, tries: 3, limitMs: 20_000 };
    notes.note({ event: 'ls-remote-timeout', ...detail });
    notes.use(logOf(loop));
    notes.note({ event: 'ls-remote-retry', ...detail });
    expect(start).toStrictEqual([{ event: 'ls-remote-timeout', detail }]);
    expect(loop).toStrictEqual([{ event: 'ls-remote-retry', detail }]);
  });
});
