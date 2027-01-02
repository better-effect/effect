import { join } from 'node:path';
import { causeOf, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { removedExportFindings } from '../src/check/removed-exports.ts';
import type { Ports } from '../src/ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const CWD = '/work/app';
const FIRST = 'src/first.ts';
const MIDDLE = 'src/middle.ts';
const LAST = 'src/last.ts';

function portsReading(readText: Ports['fs']['readText']): Ports {
  const { ports } = fakeWorld();
  return { ...ports, fs: { ...ports.fs, readText } };
}

describe('the removed exports check reads each file once', () => {
  it('[KB-3126-08] a file that cannot be read is skipped and the others are reported in order', async () => {
    const sources = new Map([
      [join(CWD, FIRST), "import { runOrThrow } from '@better-effect/core';\n"],
      [join(CWD, LAST), "import { deferred } from '@better-effect/core';\n"],
    ]);
    const reads: string[] = [];
    const ports = portsReading(async (file) => {
      reads.push(file);
      const text = sources.get(file);
      return text === undefined
        ? Promise.reject(new TypeError('unreadable'))
        : Promise.resolve(text);
    });

    const findings = await valueOfOp(removedExportFindings(CWD, [FIRST, MIDDLE, LAST], ports));

    expect(reads).toStrictEqual([join(CWD, FIRST), join(CWD, MIDDLE), join(CWD, LAST)]);
    expect(findings).toStrictEqual([
      {
        rule: 'CK-12',
        file: FIRST,
        line: 1,
        message: '`runOrThrow` was removed. Write `unwrap(await run(op))` instead.',
      },
      {
        rule: 'CK-12',
        file: LAST,
        line: 1,
        message: '`deferred` was removed. Use a plain promise instead (`Promise.withResolvers()`).',
      },
    ]);
  });

  it('[KB-3126-09] an abort during a read ends the check as aborted and reads no later file', async () => {
    const stop = new Error('stop now');
    const controller = cancellation();
    const reads: string[] = [];
    const ports = portsReading(async (file) => {
      reads.push(file);
      controller.abort(stop);
      return Promise.reject(stop);
    });

    const ended = await run(
      removedExportFindings(CWD, [FIRST, LAST], ports),
      {},
      { signal: controller.signal },
    );

    expect(ended.kind).toBe('aborted');
    expect(ended.kind === 'ok' ? undefined : causeOf(ended)).toBe(stop);
    expect(reads).toStrictEqual([join(CWD, FIRST)]);
  });
});
