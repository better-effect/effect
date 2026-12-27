import { isBoolean, isRecord, isString } from '@better-effect/kernel/guards';
import { PLAN_RUN_MODES } from '@better-effect/zf-model';
import type { ClaimChecksConfig, ReturnChecksConfig } from '@better-effect/zf-model';
import { sectionListIn, sectionRecordIn } from './cli-config-section.ts';

const SWITCHES = Object.freeze([
  'publishPlanProof',
  'redGreenTrial',
  'verdictForm',
  'planVocabulary',
  'samePlanFiles',
  'mergeNeedsThreads',
] as const);
const CLAIM_SWITCHES = Object.freeze(['mainRed', 'buildsOn', 'approvedTests'] as const);
const RUN_TARGET: Readonly<RegExp> = Object.freeze(
  /^(?:[a-z][a-z0-9._-]{0,99}:)?[a-z][a-z0-9-]{0,60}$/u,
);

function switchesIn<Name extends string>(
  source: unknown,
  names: readonly Name[],
  prefix: string,
  problems: string[],
): Partial<Record<Name, boolean>> {
  const found: Partial<Record<Name, boolean>> = {};
  if (!isRecord(source)) return found;
  for (const name of names.filter((each) => Object.hasOwn(source, each))) {
    const value = source[name];
    if (isBoolean(value)) found[name] = value;
    else problems.push(`${prefix}${name}`);
  }
  return found;
}

function planRunIn(root: unknown, problems: string[]): Pick<ReturnChecksConfig, 'planRunOnRecord'> {
  if (!isRecord(root) || !Object.hasOwn(root, 'planRunOnRecord')) return {};
  const mode = PLAN_RUN_MODES.find((each) => each === root['planRunOnRecord']);
  if (mode !== undefined) return { planRunOnRecord: mode };
  problems.push('planRunOnRecord');
  return {};
}

function isRunTarget(value: unknown): value is string {
  return isString(value) && RUN_TARGET.test(value);
}

function runTargetsIn(root: unknown, problems: string[]): Pick<ReturnChecksConfig, 'runTargets'> {
  const list = sectionListIn(root, 'runTargets', problems);
  if (list === undefined) return {};
  const targets = list.filter(isRunTarget);
  if (targets.length > 0 && targets.length === list.length) {
    return { runTargets: targets };
  }
  problems.push('runTargets');
  return {};
}

function claimChecksIn(
  root: unknown,
  problems: string[],
): { readonly claimChecks?: ClaimChecksConfig } {
  const section = sectionRecordIn(root, 'claimChecks', problems);
  return section === undefined
    ? {}
    : { claimChecks: switchesIn(section, CLAIM_SWITCHES, 'claimChecks.', problems) };
}

export function returnChecksIn(root: unknown, problems: string[]): ReturnChecksConfig {
  return {
    ...switchesIn(root, SWITCHES, '', problems),
    ...planRunIn(root, problems),
    ...runTargetsIn(root, problems),
    ...claimChecksIn(root, problems),
  };
}
