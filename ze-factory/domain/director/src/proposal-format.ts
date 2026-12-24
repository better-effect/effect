import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { passed, printedLines } from './proposal-upkeep.ts';
import type { UpkeepInput } from './proposal-upkeep.ts';

export const FORMAT_BIN = 'node_modules/oxfmt/bin/oxfmt';
export const FORMAT_ARGS: readonly string[] = Object.freeze([
  '--config',
  '.oxfmtrc.json',
  '--disable-nested-config',
  '--no-error-on-unmatched-pattern',
]);
export const FORMAT_STEP_MS = 120_000;

export function formatChanged(a: ActInput, held: Held, input: UpkeepInput): Op<void> {
  return op('format-changed')(async (inner) => {
    if (input.files.length === 0) return;
    const { d } = a;
    const ran = await inner.use(
      ranOf(
        d.exec({
          command: 'node',
          args: [
            `${d.mainClone}/${FORMAT_BIN}`,
            ...FORMAT_ARGS,
            ...input.files.map((file) => `./${file}`),
          ],
          cwd: input.path,
          env: prepareEnv(d.mainClone, d.commands.cacheFolder),
          timeout: FORMAT_STEP_MS,
        }),
      ),
    );
    if (passed(ran)) return;
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'format-failed',
      detail: { files: input.files.length, why: printedLines(ran) },
    });
  });
}
