import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';

function modelJob(
  name: string,
  fallbackMinutes: number,
  phrase: string,
  more: Pick<JobPlugin, 'otherVendorThan' | 'prepare'>,
): JobPlugin {
  return Object.freeze({ name, fallbackMinutes, ...more, model: Object.freeze({ phrase }) });
}

export const sweepJob: JobPlugin = Object.freeze(
  modelJob('sweep', 5, 'run a sweep', { prepare: askModel }),
);
export const watchJob: JobPlugin = Object.freeze(
  modelJob('watch', 15, 'watch the team', { otherVendorThan: 'sweep', prepare: askModel }),
);
export const polishJob: JobPlugin = Object.freeze(
  modelJob('polish', 360, 'polish the process', { prepare: askModel }),
);
export const healJob: JobPlugin = Object.freeze(
  modelJob('heal', 60, 'heal the process', { prepare: askModel }),
);
export const triageJob: JobPlugin = Object.freeze(
  modelJob('triage', 10, 'triage the backlog', { prepare: askModel }),
);
