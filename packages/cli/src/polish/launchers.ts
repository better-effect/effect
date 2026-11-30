// Polish launchers: headless runs of the user's AI program behind the PolishHarness port.
import type { HarnessName, PolishHarness } from '../polish.ts';
import type { Ports } from '../ports.ts';

/** The order `auto` tries programs in. */
export const HARNESS_ORDER: readonly HarnessName[] = [];

/** The program each harness is started as. */
export const HARNESS_PROGRAM: Readonly<Record<HarnessName, string>> = {
  'claude-code': '',
  codex: '',
  cursor: '',
  gemini: '',
};

/** The part of the process environment detection reads. */
export type DetectEnv = Readonly<Record<string, string | undefined>>;

/** A resolved harness choice: a launcher, or none with the reason as one report line. */
export interface HarnessChoice {
  readonly harness?: PolishHarness;
  readonly report?: string;
}

/** Builds the launcher of one harness; every process goes through the exec port. */
export function launcherFor(name: HarnessName, ports: Ports): PolishHarness {
  throw new Error(`not implemented: ${name} ${typeof ports}`);
}

/** The first installed program of `HARNESS_ORDER`, found in the PATH folders through the file port. */
export function detectHarness(ports: Ports, env: DetectEnv): Promise<HarnessName | undefined> {
  return Promise.reject(new Error(`not implemented: ${typeof ports} ${typeof env}`));
}

/** Turns `off`, `auto` or a harness name into a launcher, or into none plus a report line. */
export function resolveHarness(
  choice: 'off' | 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
): Promise<HarnessChoice> {
  return Promise.reject(new Error(`not implemented: ${choice} ${typeof ports} ${typeof env}`));
}
