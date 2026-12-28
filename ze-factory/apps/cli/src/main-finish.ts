import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT } from '@better-effect/zf-model';

export interface FinishInput {
  readonly exit: number;
  readonly moveTo?: string | undefined;
  readonly endCommands: () => void;
  readonly move: Op<void>;
  readonly report: Op<readonly string[]>;
  readonly skipped: (reason: string) => void;
}

export function finishLines(input: FinishInput): Op<readonly string[]> {
  return op('finish-lines')(async (ctx) => {
    if (input.exit === EXIT.resume && input.moveTo === undefined) {
      input.skipped('resume');
      return [];
    }
    if (input.exit !== EXIT.selfUpdate && input.exit !== EXIT.resume) return ctx.use(input.report);
    if (input.exit === EXIT.resume) input.endCommands();
    await ctx.use(input.move);
    input.skipped('self-update');
    return [];
  });
}
