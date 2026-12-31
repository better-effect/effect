import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { workerServerRow } from '../src/index.ts';
import { RECORDED } from './recorded.ts';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const NANOS = 1_000_000n;
const LINE = 'T3 server: 1 event-loop stall (longest 1.2 s), 0 tool calls, none failed';

function stallLine(minutesAgo: number): string {
  return JSON.stringify({
    resourceLogs: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 't3code-server' } }],
        },
        scopeLogs: [
          {
            logRecords: [
              {
                timeUnixNano: String(BigInt(NOW - minutesAgo * MINUTE) * NANOS),
                body: { stringValue: 'event loop stalled for 1200 ms' },
              },
            ],
          },
        ],
      },
    ],
  });
}

describe('[worker-report-server] the row of the session tool server', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'worker-report-server-'));
    writeFileSync(path.join(directory, 'logs.jsonl'), `${stallLine(5)}\n`);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  async function rowOf(args: readonly string[], env = {}): Promise<string | undefined> {
    const result = await run(workerServerRow(args, env, NOW));
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value : undefined;
  }

  it('[WRS-01] gives the server row for the table, from the folder of the flag or of the environment', async () => {
    expect(await rowOf(['--dir', directory])).toBe(LINE);
    expect(await rowOf(['--dir', directory, '--all'])).toBe(LINE);
    expect(await rowOf([], { BE_OTEL_HOME: directory })).toBe(LINE);
    expect(await rowOf(['--dir', directory, '--window', '2'])).toBeUndefined();
  });

  it('[WRS-02] gives no row for one slot, one issue, the JSON form, the self check or bad flags', async () => {
    expect(await rowOf(['--dir', directory, '--slot', 'worker-1'])).toBeUndefined();
    expect(await rowOf(['--dir', directory, '--issue', '12'])).toBeUndefined();
    expect(await rowOf(['--dir', directory, '--json'])).toBeUndefined();
    expect(await rowOf(['--dir', directory, '--self'])).toBeUndefined();
    expect(await rowOf(['--no-such-flag'])).toBeUndefined();
  });

  it('[WRS-03] gives the server row from the recorded logs and traces of the T3 server', async () => {
    expect(await rowOf(['--dir', RECORDED, '--window', '240'])).toBe(
      'T3 server: 4 event-loop stalls (longest 2.949 s), 1 tool call, none failed',
    );
  });
});
