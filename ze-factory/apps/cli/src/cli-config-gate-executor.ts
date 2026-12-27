import { isBoolean, isString, propertyOf } from '@better-effect/kernel/guards';
import {
  CI_JUDGED_GATES,
  DEFAULT_GATE_EXECUTOR,
  DEFAULT_MAX_LOCAL_WAIT_SECONDS,
  GATE_EXECUTOR_KINDS,
  GATE_POLL_MIN_SECONDS,
  GATE_READ_PRIORITIES,
} from '@better-effect/zf-model';
import type { GateExecutorConfig, GateExecutorKind } from '@better-effect/zf-model';
import { namesIn } from './cli-config-names.ts';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'gateExecutor';
const WORKFLOW_FILE: Readonly<RegExp> = Object.freeze(
  /^\.github\/workflows\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.ya?ml$/u,
);

function kindIn(section: Record<string, unknown>): GateExecutorKind | undefined {
  if (!Object.hasOwn(section, 'kind')) return DEFAULT_GATE_EXECUTOR.kind;
  const found = propertyOf(section, 'kind', isString);
  return GATE_EXECUTOR_KINDS.find((kind) => kind === found);
}

function workflowIn(section: Record<string, unknown>): string | undefined {
  if (!Object.hasOwn(section, 'workflow')) return DEFAULT_GATE_EXECUTOR.workflow;
  const found = propertyOf(section, 'workflow', isString);
  return found !== undefined && WORKFLOW_FILE.test(found) ? found : undefined;
}

function listIn(
  section: Record<string, unknown>,
  key: 'ciGates' | 'reuseWorkflows',
  allowed: (name: string) => boolean,
): readonly string[] | undefined {
  const names = namesIn(section, key, DEFAULT_GATE_EXECUTOR[key]);
  return names?.every(allowed) === true ? names : undefined;
}

function readsIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<GateExecutorConfig, 'readPriority' | 'shareReads'> {
  const named = propertyOf(section, 'readPriority', isString);
  const readPriority = GATE_READ_PRIORITIES.find((one) => one === named);
  const shareReads = propertyOf(section, 'shareReads', isBoolean);
  for (const [key, found] of Object.entries({ readPriority, shareReads })) {
    if (found === undefined && Object.hasOwn(section, key)) problems.push(`${KEY}.${key}`);
  }
  return {
    ...(readPriority === undefined ? {} : { readPriority }),
    ...(shareReads === undefined ? {} : { shareReads }),
  };
}

function overflowIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<GateExecutorConfig, 'maxLocalWaitSeconds' | 'alwaysCi'> {
  const seconds = wholeIn(section, 'maxLocalWaitSeconds', DEFAULT_MAX_LOCAL_WAIT_SECONDS, 0);
  const names = namesIn(section, 'alwaysCi', []);
  const alwaysCi =
    names?.every((name) => CI_JUDGED_GATES.includes(name)) === true ? names : undefined;
  if (seconds === undefined) problems.push(`${KEY}.maxLocalWaitSeconds`);
  if (alwaysCi === undefined) problems.push(`${KEY}.alwaysCi`);
  return {
    ...(Object.hasOwn(section, 'maxLocalWaitSeconds') && seconds !== undefined
      ? { maxLocalWaitSeconds: seconds }
      : {}),
    ...(Object.hasOwn(section, 'alwaysCi') && alwaysCi !== undefined ? { alwaysCi } : {}),
  };
}

function slowCiIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<GateExecutorConfig, 'startNeedsJob' | 'cancelLostRuns' | 'backOffMinutes'> {
  const startNeedsJob = propertyOf(section, 'startNeedsJob', isBoolean);
  const cancelLostRuns = propertyOf(section, 'cancelLostRuns', isBoolean);
  const backOffMinutes = Object.hasOwn(section, 'backOffMinutes')
    ? wholeIn(section, 'backOffMinutes', 0, 0)
    : undefined;
  for (const [key, found] of Object.entries({ startNeedsJob, cancelLostRuns, backOffMinutes })) {
    if (found === undefined && Object.hasOwn(section, key)) problems.push(`${KEY}.${key}`);
  }
  return {
    ...(startNeedsJob === undefined ? {} : { startNeedsJob }),
    ...(cancelLostRuns === undefined ? {} : { cancelLostRuns }),
    ...(backOffMinutes === undefined ? {} : { backOffMinutes }),
  };
}

export function gateExecutorIn(
  root: unknown,
  problems: string[],
): { readonly gateExecutor?: GateExecutorConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const kept = <Name extends keyof GateExecutorConfig>(
    key: Name,
    found: GateExecutorConfig[Name] | undefined,
  ): GateExecutorConfig[Name] => {
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_GATE_EXECUTOR[key];
  };
  const whole = (key: 'startSeconds' | 'limitMinutes' | 'pollSeconds', min: number): number =>
    kept(key, wholeIn(section, key, DEFAULT_GATE_EXECUTOR[key], min));
  return {
    gateExecutor: {
      kind: kept('kind', kindIn(section)),
      ciGates: kept(
        'ciGates',
        listIn(section, 'ciGates', (name) => CI_JUDGED_GATES.includes(name)),
      ),
      workflow: kept('workflow', workflowIn(section)),
      reuseWorkflows: kept(
        'reuseWorkflows',
        listIn(section, 'reuseWorkflows', (name) => WORKFLOW_FILE.test(name)),
      ),
      startSeconds: whole('startSeconds', 1),
      limitMinutes: whole('limitMinutes', 1),
      pollSeconds: whole('pollSeconds', GATE_POLL_MIN_SECONDS),
      ...readsIn(section, problems),
      ...slowCiIn(section, problems),
      ...overflowIn(section, problems),
    },
  };
}
