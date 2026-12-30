import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { DirectorConfig, Flags } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, sampleConfig, sampleFlags } from '@better-effect/zf-testkit';
import { jobIntervals, tickJobs } from '../jobs.ts';
import type { JobPorts } from '../job-kit.ts';
import type { JobConfig } from '../job-order.ts';
import { kitBoard } from '@better-effect/zf-job-contract/testkit';
import { SAMPLE_JOBS } from './job-plugins.ts';
import { value } from './job-rig.ts';
import type { JobNode } from './job-rig.ts';
import { simRig } from './job-sim.ts';
import type { SimRig } from './job-sim.ts';

export interface SeamOver {
  readonly plugins?: readonly JobPlugin[];
  readonly director?: Partial<DirectorConfig>;
  readonly passMs?: number;
  readonly config?: JobConfig;
  readonly limitsText?: string;
  readonly flags?: Partial<Flags>;
}

export interface SeamRig extends SimRig {
  readonly stall: { at: number | undefined };
  readonly tick: () => Promise<void>;
}

export function seamRig(node: JobNode, over: SeamOver = {}): SeamRig {
  const { passMs, config } = over;
  const rig = simRig(node, {
    ...(passMs === undefined ? {} : { passMs }),
    ...(config === undefined ? {} : { config }),
  });
  const stall: { at: number | undefined } = { at: undefined };
  const plugins = over.plugins ?? SAMPLE_JOBS;
  const ports: JobPorts = {
    ...rig.ports,
    plugins,
    intervals: { ...jobIntervals('', plugins), missing: [] },
    board: kitBoard(rig.sim.board),
    facts: {
      repository: SAMPLE_REPOSITORY,
      limitsText: over.limitsText ?? '',
      config: sampleConfig(over.director),
      flags: sampleFlags(over.flags),
    },
    signals: { stalledAt: () => stall.at },
  };
  const { memory, sim } = rig;
  return {
    ports,
    memory,
    sim,
    stall,
    tick: async () => value(tickJobs(ports, { memory, retiring: new Set() })),
  };
}
