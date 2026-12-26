import process from 'node:process';
import { run } from '@better-effect/kernel';
import { valueOf } from '@better-effect/zf-testkit';
import { describe, expect, it } from '@rstest/core';
import { digestOf } from '../src/detached-job.ts';
import { environmentOf, tracedEnvironment } from '../src/exec-environment.ts';
import { execOf } from '../src/exec-of.ts';

const PARENT = `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`;
const LEAKY = Object.freeze({ PATH: '/bin', TRACEPARENT: 'old', TRACESTATE: 'old' });
const NODE = Object.freeze({ command: process.execPath, timeout: 20_000 });
const PRINT = Object.freeze(['-e', 'process.stdout.write(String(process.env.TRACEPARENT))']);

describe('the trace context of a child process: unit tests generated from this BDD description: Given a parent trace, When a gate or a heavy job starts, Then it gets TRACEPARENT; When any other command starts, such as a command of the session host, Then it gets none; When the telemetry is off, Then no child gets one, and one that the runner inherited is removed; the digest of a job never sees it', () => {
  it('[TPAR-01] a gate and a heavy job get the context (valid)', () => {
    const env = environmentOf(LEAKY, {});
    expect(tracedEnvironment(env, { heavy: true }, () => PARENT)['TRACEPARENT']).toBe(PARENT);
    expect(tracedEnvironment(env, { gate: 'x' }, () => PARENT)['TRACEPARENT']).toBe(PARENT);
  });

  it('[TPAR-02] another command gets none, and an inherited context is removed (invalid)', () => {
    const env = tracedEnvironment(environmentOf(LEAKY, {}), {}, () => PARENT);
    expect([env['TRACEPARENT'], env['TRACESTATE'], env['PATH']]).toStrictEqual([
      undefined,
      undefined,
      '/bin',
    ]);
  });

  it('[TPAR-03] with the telemetry off or outside a span nothing is set (exceptional)', () => {
    const env = environmentOf(LEAKY, {});
    expect(tracedEnvironment(env, { heavy: true }, undefined)['TRACEPARENT']).toBeUndefined();
    expect(tracedEnvironment(env, { heavy: true }, () => undefined)['TRACEPARENT']).toBeUndefined();
  });

  it('[TPAR-04] a real child sees the context only as a gate, and its input and digest stay the same (valid)', async () => {
    const exec = execOf(process.env, { traceParent: () => PARENT });
    const input = { ...NODE, args: PRINT };
    const gate = { ...input, gate: 'x' };
    const before = digestOf(gate);
    expect(valueOf(await run(exec(gate))).stdout).toBe(PARENT);
    expect(valueOf(await run(exec(input))).stdout).toBe('undefined');
    expect(digestOf(gate)).toBe(before);
    expect(gate).not.toHaveProperty('env');
  });
});
