import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import type { GateRuntime } from '../finish-types.ts';
import type { FinishSeed } from './finish-bench.ts';

export function flagsOf(seed: FinishSeed): {
  stopped: boolean;
  stopping: boolean;
  capCut: boolean;
} {
  return {
    stopped: seed.stoppedFlag ?? false,
    stopping: false,
    capCut: seed.capCutFlag ?? false,
  };
}

export function remoteOf(seed: FinishSeed): Readonly<Record<string, string>> {
  const remote = seed.git?.remote ?? {
    [`issue-${String(SAMPLE_ISSUE)}`]: SAMPLE_SHA,
    main: SAMPLE_SHA,
  };
  const tracked = Object.entries(remote).map(([branch, sha]): [string, string] => [
    `origin/${branch}`,
    sha,
  ]);
  return { ...Object.fromEntries(tracked), ...remote };
}

export function besideOf(seed: FinishSeed): Pick<GateRuntime, 'lanes' | 'lintParts'> {
  return {
    ...(seed.gateLanes === undefined ? {} : { lanes: seed.gateLanes }),
    ...(seed.lintParts === undefined ? {} : { lintParts: seed.lintParts }),
  };
}

export function benchText(file: string): string | undefined {
  if (file.endsWith('/.modules.yaml')) return 'layout: bench';
  if (file.endsWith('/repository.log')) return '✔  nx run tools:changed-lint';
  return undefined;
}
