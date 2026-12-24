import { gapUsage } from '@better-effect/zf-model';
import type { TraceFields } from '../trace-marker.ts';
import type { TraceRecord } from '../trace-record.ts';

export const SAMPLE_RECORD: TraceRecord = Object.freeze({
  issue: 3611,
  stage: 'green',
  round: 2,
  harness: 'claude',
  stageSince: '2026-12-21T17:58:40Z',
  claimed: '2026-12-21T18:15:02Z',
  ended: '2026-12-21T18:41:37Z',
  agentS: 1210,
  gatesS: 244,
  heavyWaitS: 95,
  failureClass: 'none',
  gate: 'clean-room',
});

export const SAMPLE_STEPS = Object.freeze([
  Object.freeze({ step: 'claim-an-item', seconds: 9 }),
  Object.freeze({ step: 'write-the-code', seconds: 1586 }),
]);

export function sampleTraceFields(patch: Partial<TraceFields> = {}): TraceFields {
  return {
    worker: 'octo/mbp/mbp-worker-1',
    model: 'claude-sonnet-5-5',
    run: 'octo/mbp/mbp-worker-1@20261221T181502Z',
    outcome: 'handed-off',
    offPath: 0,
    usage: gapUsage('no-telemetry', '2026-12-21'),
    record: SAMPLE_RECORD,
    steps: SAMPLE_STEPS,
    read: [],
    extra: [],
    ...patch,
  };
}
