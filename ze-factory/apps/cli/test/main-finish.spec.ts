import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { EXIT } from '@better-effect/zf-model';
import { finishLines } from '../src/main-finish.ts';

function rig(
  exit: number,
  moveTo?: string,
): {
  readonly calls: string[];
  readonly run: () => ReturnType<typeof run<readonly string[], never>>;
} {
  const calls: string[] = [];
  const input = {
    exit,
    moveTo,
    endCommands: () => {
      calls.push('end commands');
    },
    move: op('move')(async () => {
      calls.push('move');
      return Promise.resolve();
    }),
    report: op('report')(async () => {
      calls.push('report');
      return Promise.resolve(['summary line']);
    }),
    skipped: (reason: string) => {
      calls.push(`skipped ${reason}`);
    },
  };
  return { calls, run: async () => run(finishLines(input)) };
}

describe('main finish: unit tests generated from this BDD description: Given a drained runner that ends with an exit code, When the end prints its summary, Then a self update (75) moves the clone first, reads no event file and writes one summary-skipped event, and every other exit reads the report and moves nothing', () => {
  it('[AD-MFN-01] exit 75 moves the clone, skips the report and says why (valid)', async () => {
    const found = rig(EXIT.selfUpdate);
    const result = await found.run();
    expect(result).toStrictEqual({ kind: 'ok', value: [] });
    expect(found.calls).toStrictEqual(['move', 'skipped self-update']);
  });

  it('[AD-MFN-02] exit 0 and a fault read the report and move nothing (valid)', async () => {
    for (const exit of [0, 1, 4]) {
      const found = rig(exit);
      const result = await found.run();
      expect(result).toStrictEqual({ kind: 'ok', value: ['summary line'] });
      expect(found.calls).toStrictEqual(['report']);
    }
  });

  it('[RSM-23] exit 76 moves nothing, skips the report and says why (valid)', async () => {
    const found = rig(EXIT.resume);
    expect(await found.run()).toStrictEqual({ kind: 'ok', value: [] });
    expect(found.calls).toStrictEqual(['skipped resume']);
  });

  it('[ADSU-39] exit 76 of a self update ends the commands that are left, then moves the clone and skips the report, and a commit on another exit changes nothing (valid, invalid)', async () => {
    const found = rig(EXIT.resume, 'b'.repeat(40));
    expect(await found.run()).toStrictEqual({ kind: 'ok', value: [] });
    expect(found.calls).toStrictEqual(['end commands', 'move', 'skipped self-update']);
    const other = rig(EXIT.ok, 'b'.repeat(40));
    await other.run();
    expect(other.calls).toStrictEqual(['report']);
  });

  it('[AD-MFN-03] a report that would never end is not started on a self update (exceptional)', async () => {
    const calls: string[] = [];
    const result = await run(
      finishLines({
        exit: EXIT.selfUpdate,
        endCommands: () => undefined,
        move: op('move-late')(async () => {
          calls.push('move');
          return Promise.resolve();
        }),
        report: op('never')(async () => {
          calls.push('report');
          return Promise.resolve([]);
        }),
        skipped: () => undefined,
      }),
    );
    expect(result.kind).toBe('ok');
    expect(calls).toStrictEqual(['move']);
  });
});
