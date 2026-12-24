import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gateStartFindings } from '@better-effect/zf-gates';
import type { WiringContext } from './loop-context.ts';

export function startRefusalOf(
  c: WiringContext,
): ((state: string) => Op<string | undefined>) | undefined {
  const { programFound } = c.deps;
  if (programFound === undefined) return undefined;
  const { config, mainClone } = c.plan;
  return () =>
    op('wiring-gate-start')(async (ctx) => {
      const found = await ctx.use(
        gateStartFindings(
          {
            exists: (file) => c.deps.files.exists(file),
            readText: (file) => c.deps.files.readText(file),
            programFound,
          },
          {
            mainClone,
            commands: {
              redScope: config.redScope,
              cleanRoom: config.cleanRoom,
              cacheFolder: config.nxCacheFolder,
              preflight: config.preflight,
              planBase: config.planBase,
              frozenPaths: config.frozenPaths,
            },
          },
        ),
      );
      return found.length === 0
        ? undefined
        : found.map((each) => `${each.gate}: ${each.why}`).join('; ');
    });
}
