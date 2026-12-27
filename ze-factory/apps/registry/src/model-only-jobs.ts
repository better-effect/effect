import type { JobPlugin } from '@better-effect/zf-job-contract';

export const sweepJob: JobPlugin = Object.freeze({
  name: 'sweep',
  fallbackMinutes: 5,
  model: Object.freeze({ phrase: 'run a sweep' }),
});

export const watchJob: JobPlugin = Object.freeze({
  name: 'watch',
  fallbackMinutes: 15,
  otherVendorThan: 'sweep',
  model: Object.freeze({ phrase: 'watch the team' }),
});

export const polishJob: JobPlugin = Object.freeze({
  name: 'polish',
  fallbackMinutes: 360,
  model: Object.freeze({ phrase: 'polish the process' }),
});

export const healJob: JobPlugin = Object.freeze({
  name: 'heal',
  fallbackMinutes: 60,
  model: Object.freeze({ phrase: 'heal the process' }),
});

export const triageJob: JobPlugin = Object.freeze({
  name: 'triage',
  fallbackMinutes: 10,
  model: Object.freeze({ phrase: 'triage the backlog' }),
});
