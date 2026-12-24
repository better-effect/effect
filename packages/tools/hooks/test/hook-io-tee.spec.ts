import { run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { TEE_TAIL_LIMIT, runTeedOp } from '../src/airlocks/hook-io.ts';
import type { Captured } from '../src/airlocks/hook-io.ts';

const MISSING_COMMAND = 'better-effect-missing-command';
const LIVE_PAUSE_MS = 400;
const LIVE_MARGIN_MS = 200;
const LINE_WIDTH = 1024;
const LINE_COUNT = 1200;
const LAST_LINE = 'last-line';
const FIRST_LINE = 'first-line';
const EXIT_CLEAN = 0;
const EXIT_FAILED = 3;

interface Seen {
  readonly at: number;
  readonly text: string;
}

let stdoutSeen: Seen[] = [];
let stderrSeen: Seen[] = [];

function textOf(chunk: string | Uint8Array): string {
  return typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
}

beforeEach(() => {
  stdoutSeen = [];
  stderrSeen = [];
  rs.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stdoutSeen.push({ at: Date.now(), text: textOf(chunk) });
    return true;
  });
  rs.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stderrSeen.push({ at: Date.now(), text: textOf(chunk) });
    return true;
  });
});

afterEach(() => {
  rs.restoreAllMocks();
});

async function runChild(script: string): Promise<Result<Captured, ScriptIoError>> {
  return await run(runTeedOp(process.execPath, ['-e', script], { cwd: process.cwd() }));
}

function failureMessage(result: Result<Captured, ScriptIoError>): string {
  return result.kind === 'failure' ? result.error.message : `not a failure: ${result.kind}`;
}

function joined(seen: readonly Seen[]): string {
  return seen.map((entry) => entry.text).join('');
}

describe('[hook-io] runTeedOp shows the output of a command while it runs and keeps it', () => {
  it('[HIO-01] a child that writes to stdout and stderr reaches both streams while it runs and both are captured', async () => {
    const script = `process.stdout.write('out-line\\n'); process.stderr.write('err-line\\n'); setTimeout(() => {}, ${String(LIVE_PAUSE_MS)});`;
    const result = await runChild(script);
    const resolvedAt = Date.now();
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value.status : undefined).toBe(EXIT_CLEAN);
    expect(result.kind === 'ok' ? result.value.output : '').toContain('out-line');
    expect(result.kind === 'ok' ? result.value.output : '').toContain('err-line');
    expect(joined(stdoutSeen)).toContain('out-line');
    expect(joined(stdoutSeen)).not.toContain('err-line');
    expect(joined(stderrSeen)).toContain('err-line');
    expect(joined(stderrSeen)).not.toContain('out-line');
    const first = stdoutSeen.find((entry) => entry.text.includes('out-line'));
    expect(first === undefined ? resolvedAt : resolvedAt - first.at).toBeGreaterThan(
      LIVE_MARGIN_MS,
    );
  });

  it('[HIO-02] a child that ends with a non-zero status returns that status with its output', async () => {
    const result = await runChild(
      `process.stdout.write('done\\n'); process.exitCode = ${String(EXIT_FAILED)};`,
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value.status : undefined).toBe(EXIT_FAILED);
    expect(result.kind === 'ok' ? result.value.output : '').toContain('done');
  });

  it('[HIO-03] a command that does not exist returns an error that names the command', async () => {
    const result = await run(runTeedOp(MISSING_COMMAND, [], { cwd: process.cwd() }));
    expect(result.kind).toBe('failure');
    expect(failureMessage(result)).toContain(MISSING_COMMAND);
  });

  it('[HIO-04] output over the tail limit keeps only the tail and its final line', async () => {
    const script = [
      `process.stdout.write('${FIRST_LINE}\\n');`,
      `const line = 'x'.repeat(${String(LINE_WIDTH - 1)}) + '\\n';`,
      `for (let index = 0; index < ${String(LINE_COUNT)}; index += 1) process.stdout.write(line);`,
      `process.stdout.write('${LAST_LINE}\\n');`,
    ].join(' ');
    const result = await runChild(script);
    const output = result.kind === 'ok' ? result.value.output : '';
    expect(result.kind).toBe('ok');
    expect(output.length).toBeGreaterThan(0);
    expect(output.length).toBeLessThanOrEqual(TEE_TAIL_LIMIT);
    expect(output.endsWith(`${LAST_LINE}\n`)).toBe(true);
    expect(output).not.toContain(FIRST_LINE);
  });

  it('[HIO-05] a child ended by a signal returns an error that names the signal', async () => {
    const result = await runChild(
      `process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000);`,
    );
    expect(result.kind).toBe('failure');
    expect(failureMessage(result)).toContain('SIGTERM');
  });
});
