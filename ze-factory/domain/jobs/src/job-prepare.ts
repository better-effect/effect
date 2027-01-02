import { stillHeld } from './job-beat.ts';
import { comparisonIn } from './offline-replay.ts';
import { timeout } from '@better-effect/core';
import type { TimeoutLimitError } from '@better-effect/core';
import { op, settle, settleSync } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { oneLineOf } from '@better-effect/zf-job-contract';
import type {
  JobFault,
  JobFile,
  JobInput,
  JobPass,
  JobPlugin,
  PassPlan,
} from '@better-effect/zf-job-contract';
import { LEASE_MS, messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { JobPorts, PassCause } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';
import { INPUTS_FOLDER, TEAM_STATE_FILE } from './job-order-text.ts';
import { initialOrdersIn } from './initial-orders.ts';
import { completedIn, passPortsOf } from './pass-ports.ts';

export const PREPARE_WORK_MS = LEASE_MS / 3;
export const PREPARE_LIMIT_MS = LEASE_MS / 2;
export const PREPARE_FAILED_EVENT = 'job-prepare-failed';
export const INPUT_NAME = Object.freeze(/^[a-z0-9][a-z0-9-]*\.json$/u);
const WHY_MAX = 200;
const INPUT_KINDS: readonly string[] = Object.freeze(['file', 'note']);
const PLAN_KINDS: readonly string[] = Object.freeze(['done', 'ask-model']);
const FAULT_NAMES: readonly string[] = Object.freeze([
  'TrackerError',
  'GhRateLimitError',
  'PickError',
  'GitError',
  'StateError',
  'TimeoutLimitError',
]);
const JSON_INDENT = 2;

export type Prepared =
  | { readonly kind: 'planned'; readonly plan: PassPlan }
  | { readonly kind: 'failed'; readonly cause: PassCause };

export interface PrepareInput {
  readonly plugin: JobPlugin;
  readonly self: LeaseSelf;
  readonly runId: string;
  readonly runDir: string;
  readonly now: number;
  readonly endsAt: string;
}

export function faultCauseOf(fault: JobFault | TimeoutLimitError): PassCause {
  switch (fault.name) {
    case 'TrackerError':
      return fault.class;
    case 'GhRateLimitError':
      return 'rate-limited';
    case 'PickError':
    case 'GitError':
      return 'read-failed';
    case 'StateError':
      return 'state-failed';
    case 'TimeoutLimitError':
      return 'pass-too-long';
    default:
      return fault satisfies never;
  }
}

function filesOf(plan: PassPlan): readonly JobFile[] {
  return plan.kind === 'done'
    ? (plan.files ?? [])
    : plan.inputs.filter(
        (input): input is Extract<JobInput, { kind: 'file' }> => input.kind === 'file',
      );
}

function isLine(input: JobInput): boolean {
  return (
    INPUT_KINDS.includes(input.kind) && isString(input.kind === 'file' ? input.about : input.text)
  );
}

function isAnswer(plugin: JobPlugin, plan: PassPlan): boolean {
  if (!PLAN_KINDS.includes(plan.kind)) return false;
  if (plan.kind === 'done') return isString(plan.summary);
  return plugin.model !== undefined && plan.inputs.every(isLine);
}

function isSound(plugin: JobPlugin, plan: PassPlan): boolean {
  if (!isAnswer(plugin, plan)) return false;
  const names = filesOf(plan).map(({ name }) => name);
  return (
    new Set(names).size === names.length &&
    names.every((name) => INPUT_NAME.test(name) && `${INPUTS_FOLDER}/${name}` !== TEAM_STATE_FILE)
  );
}

interface InputText {
  readonly name: string;
  readonly text: string;
}

function textsOf(plugin: JobPlugin, plan: PassPlan): readonly InputText[] | undefined {
  const made = settleSync(() =>
    isSound(plugin, plan)
      ? filesOf(plan).map(({ name, value }) => ({
          name,
          text: JSON.stringify(value, null, JSON_INDENT),
        }))
      : undefined,
  );
  if (made.kind !== 'ok') return undefined;
  return made.value?.every(({ text }) => isString(text)) === true ? made.value : undefined;
}

function writeInputs(
  ports: JobPorts,
  runDir: string,
  texts: readonly InputText[],
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-write-inputs')(async (ctx) => {
    for (const { name, text } of texts) {
      await ctx.use(ports.files.runs.write(runDir, `${INPUTS_FOLDER}/${name}`, text));
    }
  });
}

function causeOfEnd(
  ended: Exclude<Result<unknown, JobFault | TimeoutLimitError>, { readonly kind: 'ok' }>,
): PassCause {
  return ended.kind === 'failure' && isRecord(ended.error) && FAULT_NAMES.includes(ended.error.name)
    ? faultCauseOf(ended.error)
    : 'code-fault';
}

export function preparePass(ports: JobPorts, input: PrepareInput): Op<Prepared> {
  return op('job-prepare')(async (ctx): Promise<Prepared> => {
    const { plugin, now } = input;
    const failed = (cause: PassCause, why: string): Prepared => {
      ports.log.event({
        slot: input.self.slot,
        runId: input.runId,
        event: PREPARE_FAILED_EVENT,
        detail: { job: plugin.name, cause, why: oneLineOf(why, WHY_MAX) },
      });
      return { kind: 'failed', cause };
    };
    const passPorts = passPortsOf(ports, {
      self: input.self,
      completed: completedIn(ports, input),
      initialOrders: initialOrdersIn(ports, input),
      comparison: comparisonIn(ports, input),
    });
    const pass: JobPass = {
      stillHeld: () => stillHeld(ports, input.self, input.runId),
      runId: input.runId,
      startedAt: now,
      endsAt: input.endsAt,
      mayGoOn: () => ports.clock.now() - now < PREPARE_WORK_MS,
    };
    const work = op<{ errors: JobFault }>('job-prepare-call')(async (inner) =>
      inner.use(plugin.prepare(passPorts, pass)),
    );
    const ended = await ctx.use(settle(timeout(work, PREPARE_LIMIT_MS)));
    ctx.signal.throwIfAborted();
    if (ended.kind !== 'ok') return failed(causeOfEnd(ended), messageOf(ended));
    const plan = ended.value;
    const texts = textsOf(plugin, plan);
    if (texts === undefined) return failed('code-fault', 'the plan of the pass is not valid');
    const written = await ctx.use(settle(writeInputs(ports, input.runDir, texts)));
    ctx.signal.throwIfAborted();
    if (written.kind !== 'ok') return failed(causeOfEnd(written), messageOf(written));
    return { kind: 'planned', plan };
  });
}
