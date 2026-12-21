import { op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import { ranOf } from '@better-effect/zf-ports/internal/exec-ran.ts';
import type { ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';
import { valueOf } from '@better-effect/zf-process-rules/testkit';

const OUTPUT: ExecOutput = { code: 3, stdout: 'out', stderr: 'err' };

describe('exec-ran: unit tests generated from this BDD description: Given a command run that can finish with an output or fail with an exec error, When ranOf settles it, Then an output of any exit code becomes a ran value that keeps it, an exec error becomes an error value with its message, and a defect is not swallowed', () => {
  it('[ADXR-01] an output keeps its exit code and text (valid)', async () => {
    const source = op('source')(async () => Promise.resolve(OUTPUT));
    expect(valueOf(await run(ranOf(source)))).toStrictEqual({ kind: 'ran', output: OUTPUT });
  });

  it('[ADXR-02] a zero exit code is still a ran value (valid)', async () => {
    const quiet: ExecOutput = { code: 0, stdout: '', stderr: '' };
    const source = op('source')(async () => Promise.resolve(quiet));
    expect(valueOf(await run(ranOf(source)))).toStrictEqual({ kind: 'ran', output: quiet });
  });

  it('[ADXR-03] an exec error gives an error value with its message (invalid)', async () => {
    const source = op<{ errors: ExecError }>('source')(async (ctx): Promise<ExecOutput> => {
      await Promise.resolve();
      return ctx.fail(new ExecError({ message: 'late', command: ['pnpm'], reason: 'timeout' }));
    });
    expect(valueOf(await run(ranOf(source)))).toStrictEqual({ kind: 'error', text: 'late' });
  });

  it('[ADXR-04] a thrown defect is not turned into a value (exceptional)', async () => {
    const source = op('source')(async (): Promise<ExecOutput> => {
      await Promise.resolve();
      return panic(new Error('boom'));
    });
    const result = await run(ranOf(source));
    expect(result.kind).toBe('defect');
  });
});
