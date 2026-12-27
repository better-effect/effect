import type { SlotRecord } from '@better-effect/zf-model';
import { noteOnce } from './candidate-skip.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { escalationLimitsOf } from './escalation.ts';
import type { EscalationLimits } from './escalation.ts';
import { orphanWaitOf } from './orphan-wait.ts';

export interface CheckLimits {
  readonly escalation: EscalationLimits;
  readonly orphanWaitMs?: number;
}

export function checkLimitsOf(ports: CandidatePorts, slot: SlotRecord): CheckLimits {
  const escalation = escalationLimitsOf(ports.limitsText);
  for (const key of escalation.invalid) {
    noteOnce(ports, `limit-invalid-${key}`, () => {
      ports.log.event({ slot: slot.slot, event: 'limit-invalid', detail: { key } });
    });
  }
  const orphan = orphanWaitOf(ports.limitsText);
  return orphan === undefined ? { escalation } : { escalation, orphanWaitMs: orphan };
}
