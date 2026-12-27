import { notImplemented } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { DirectorState, StateError } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
import type { IntakePorts } from './job-intake.ts';
import type { KindPorts } from './intake-kinds.ts';
import type { TakePorts } from './intake-take.ts';
import type { IntakeOutcome, IntakePolicy } from './intake-types.ts';

export interface IntakePassPorts extends TakePorts {
  readonly tracker: TakePorts['tracker'] & KindPorts['tracker'];
  readonly runs: Pick<RunFolderPort, 'read' | 'write'>;
  readonly intake?: IntakePorts | undefined;
  readonly clock: Clock;
  readonly completed: (runId: string) => Op<boolean, StateError>;
}
export interface IntakePassInput {
  readonly runId: string;
  readonly runDir: string;
  readonly home: string;
  readonly state: DirectorState;
  readonly policy?: IntakePolicy | undefined;
}

export const prepareIntake: (
  ports: IntakePassPorts,
  input: IntakePassInput,
) => Op<IntakeOutcome, StateError> = notImplemented;
