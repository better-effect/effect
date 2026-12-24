import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { bedAt, runSetup, TIMEOUT, writeFile } from './support/setup-fixture.ts';
import type { Bed } from './support/setup-fixture.ts';

const MEBIBYTE = 1_048_576;

function record(service: string): string {
  return `{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"${service}"}}]}}]}\n`;
}

function servicesLine(output: string): string {
  return output.split('\n').find((line) => line.includes('services seen')) ?? '';
}

describe('[setup-otel-services] the check names each service and the signals it was seen in', () => {
  let root = '';
  let bed: Bed = { home: '', base: '', bin: '' };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'setup-otel-services-'));
    bed = bedAt(root);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[SOS-01] lists a service that sent only metrics with its signal',
    () => {
      writeFile(path.join(bed.base, 'metrics.jsonl'), record('grok-cli'));
      expect(servicesLine(runSetup(bed, ['--check']))).toContain('grok-cli (metrics)');
    },
    TIMEOUT,
  );

  it(
    '[SOS-02] lists a service of both files once, with both signals',
    () => {
      writeFile(path.join(bed.base, 'logs.jsonl'), record('codex') + record('codex'));
      writeFile(path.join(bed.base, 'metrics.jsonl'), record('codex') + record('grok-cli'));
      const line = servicesLine(runSetup(bed, ['--check']));
      expect(line).toContain('codex (logs, metrics)');
      expect(line).toContain('grok-cli (metrics)');
      expect(line.split('codex')).toHaveLength(2);
    },
    TIMEOUT,
  );

  it(
    '[SOS-03] lists a service of the logs file with the logs signal',
    () => {
      writeFile(path.join(bed.base, 'logs.jsonl'), record('claude-code'));
      expect(servicesLine(runSetup(bed, ['--check']))).toContain('claude-code (logs)');
    },
    TIMEOUT,
  );

  it(
    '[SOS-04] [regression] ignores the rotated files',
    () => {
      writeFile(path.join(bed.base, 'logs.jsonl'), record('current'));
      writeFile(path.join(bed.base, 'logs-2026-12-01T00-00-00.000.jsonl'), record('rotated-logs'));
      writeFile(
        path.join(bed.base, 'metrics-2026-12-01T00-00-00.000.jsonl'),
        record('rotated-metrics'),
      );
      const line = servicesLine(runSetup(bed, ['--check']));
      expect(line).toContain('services seen');
      expect(line).not.toContain('rotated');
    },
    TIMEOUT,
  );

  it(
    '[SOS-05] reads only the end of a very large file',
    () => {
      const filler = `${'x'.repeat(1023)}\n`.repeat(MEBIBYTE / 1024);
      writeFile(
        path.join(bed.base, 'metrics.jsonl'),
        record('early-only') + filler.repeat(40) + record('late-service'),
      );
      const line = servicesLine(runSetup(bed, ['--check']));
      expect(line).toContain('late-service (metrics)');
      expect(line).not.toContain('early-only');
    },
    TIMEOUT,
  );

  it(
    '[SOS-06] [regression] says that none is seen yet when both files hold no service',
    () => {
      expect(servicesLine(runSetup(bed, ['--check']))).toMatch(
        /services seen[^\n]*(none yet|setup-otel)/u,
      );
    },
    TIMEOUT,
  );
});
