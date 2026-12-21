import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { HarnessName } from '../polish.ts';
import { HARNESS_PROGRAM, resolveHarness } from '../polish/launchers.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export interface PolishChoice {
  readonly options: Pick<UpgradeOptions, 'polish' | 'polishUnavailable'>;
  readonly line: string;
}

const NO_REPORT = '';

export const polishNotice = (name: HarnessName): string =>
  `better-effect upgrade: polish loop on: ${name} (${HARNESS_PROGRAM[name]}) runs headless after the deterministic pass and may edit source files`;

export const choosePolish = (
  choice: 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
): Op<PolishChoice> =>
  op('choosePolish')(async (ctx): Promise<PolishChoice> => {
    const resolved = await ctx.use(resolveHarness(choice, ports, env));
    if (resolved.harness === undefined) {
      const report = resolved.report ?? NO_REPORT;
      return { options: { polishUnavailable: report }, line: report };
    }
    return {
      options: { polish: { harness: resolved.harness } },
      line: polishNotice(resolved.harness.name),
    };
  });
