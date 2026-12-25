import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, describe, expect, it } from '@rstest/core';
import { DEFAULT_LIMITS, report } from '../src/index.ts';
import type { LogRecord, Options } from '../src/index.ts';

const NOW = Date.now();
const MINUTE = 60_000;
const homes: string[] = [];

function nanos(at: number): string {
  return String(BigInt(at) * 1_000_000n);
}

function lineOf(fields: string, body: string): string {
  return `{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"svc"}}]},"scopeLogs":[{"logRecords":[{${fields},"body":{"stringValue":"${body}"}}]}]}]}`;
}

function optionsOf(directory: string): Options {
  return {
    directory,
    window: 10 * MINUTE,
    limits: DEFAULT_LIMITS,
    slot: undefined,
    session: undefined,
    all: true,
    json: true,
  };
}

async function bodiesOf(lines: readonly string[]): Promise<readonly string[]> {
  const directory = mkdtempSync(path.join(tmpdir(), 'otel-report-window.'));
  homes.push(directory);
  writeFileSync(path.join(directory, 'logs.jsonl'), `${lines.join('\n')}\n`);
  const seen: string[] = [];
  const tap = (record: LogRecord): void => {
    seen.push(record.body);
  };
  const result = await run(report([], optionsOf(directory), NOW, [], tap));
  expect(result.kind).toBe('ok');
  return seen;
}

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

describe('otel report window: unit tests generated from this BDD description: Given a log file with old and new lines, When the report reads the window of ten minutes, Then the records of lines before the window never reach the tap while the new records do (ORW-01), a record whose time comes from the text attribute or from the observed time is kept (ORW-02), and a line that is no JSON is ignored without a failure (ORW-03)', () => {
  it('[ORW-01] old lines are dropped and new lines are kept in their order (valid)', async () => {
    const seen = await bodiesOf([
      lineOf(`"timeUnixNano":"${nanos(NOW - 60 * MINUTE)}"`, 'old'),
      lineOf(`"timeUnixNano":"${nanos(NOW - MINUTE)}"`, 'recent'),
      lineOf(`"timeUnixNano":"${nanos(NOW)}"`, 'now'),
    ]);
    expect(seen).toStrictEqual(['recent', 'now']);
  });

  it('[ORW-02] a record with its time in the text attribute or only in the observed time is kept (exceptional)', async () => {
    const stamp = `"attributes":[{"key":"event.timestamp","value":{"stringValue":"${new Date(NOW - MINUTE).toISOString()}"}}]`;
    const seen = await bodiesOf([
      lineOf(`"timeUnixNano":"0",${stamp}`, 'stamped'),
      lineOf(`"observedTimeUnixNano":"${nanos(NOW - MINUTE)}"`, 'observed'),
      lineOf(`"observedTimeUnixNano":"${nanos(NOW - 90 * MINUTE)}"`, 'observed-old'),
    ]);
    expect(seen).toStrictEqual(['stamped', 'observed']);
  });

  it('[ORW-03] a line that is no JSON and an empty line are ignored (invalid)', async () => {
    const seen = await bodiesOf(['not json', '', lineOf(`"timeUnixNano":"${nanos(NOW)}"`, 'kept')]);
    expect(seen).toStrictEqual(['kept']);
  });
});
