import type { HarnessName } from '../polish.ts';
import { promiseOfOp } from '../airlocks/op-promise.ts';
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

export async function choosePolish(
  choice: 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
): Promise<PolishChoice> {
  const resolved = await promiseOfOp(resolveHarness(choice, ports, env));
  if (resolved.harness === undefined) {
    const report = resolved.report ?? NO_REPORT;
    return { options: { polishUnavailable: report }, line: report };
  }
  return {
    options: { polish: { harness: resolved.harness } },
    line: polishNotice(resolved.harness.name),
  };
}
