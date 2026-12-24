import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gateStartFindings } from '@better-effect/zf-gates';
import type { StartDeps } from '@better-effect/zf-gates';
import type { DirectorConfig } from '@better-effect/zf-model';
import { lineOf } from './check-line.ts';
import type { CheckLine } from './check-line.ts';

const NAME = 'gate commands';
const FIX = 'install the program or build the file that the gate names, then start again';

export function gateStartLine(
  input: { readonly mainClone: string; readonly config: DirectorConfig },
  deps: StartDeps,
): Op<CheckLine> {
  const { mainClone, config } = input;
  return op('check-gate-start')(async (ctx) => {
    const found = await ctx.use(
      gateStartFindings(deps, {
        mainClone,
        commands: {
          redScope: config.redScope,
          cleanRoom: config.cleanRoom,
          cacheFolder: config.nxCacheFolder,
          preflight: config.preflight,
          planBase: config.planBase,
          frozenPaths: config.frozenPaths,
        },
      }),
    );
    return found.length === 0
      ? lineOf('4c', NAME, 'OK', 'every gate can start in the main clone')
      : lineOf(
          '4c',
          NAME,
          'FAIL',
          found.map((each) => `${each.gate}: ${each.why}`).join('; '),
          FIX,
        );
  });
}
