import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import {
  DECIDE_MODEL_PATTERN,
  DEFAULT_DECIDE,
  DEFAULT_QUESTIONS_TO_QUORUM,
  DECIDE_QUORUM_NAMES,
  DEFAULT_UNSTAFFED_MINUTES,
  DEFAULT_HEAL_MAIN_CLONE,
  DEFAULT_FROZEN_PATHS,
  DEFAULT_HEAVY_QUEUE,
  DEFAULT_PLAN_BASE,
  DEFAULT_PERMISSION_PROMPTS,
  DEFAULT_ROOM_PREPARE_STAGES,
  DEFAULT_PREFLIGHT,
  DEFAULT_SANDBOX_WORK_ORDERS,
  DEFAULT_TRUSTED_LOGINS,
  UsageError,
  WORK_STATE_NAMES,
  isHarnessID,
} from '@better-effect/zf-model';
import type {
  DecideConfig,
  DirectorConfig,
  HeavyQueueConfig,
  PermissionPromptsConfig,
  WorkState,
} from '@better-effect/zf-model';
import { namesIn } from './cli-config-names.ts';
import { localGatesOf } from './cli-config-gates.ts';
import { followWindowIn } from './cli-config-follow.ts';
import { machineLoadIn } from './cli-config-machine-load.ts';
import { prepareWidthIn } from './cli-config-prepare-width.ts';
import { shortByCoresIn } from './cli-config-short-cores.ts';
import { cpuTargetIn } from './cli-config-cpu-target.ts';
import { backgroundAgeIn } from './cli-config-background-age.ts';
import { stepsApartIn } from './cli-config-steps-apart.ts';
import { keepPlacesIn } from './cli-config-keep-places.ts';
import { cloneCareIn } from './cli-config-clone-care.ts';
import { intakeConfigOf } from './cli-config-intake.ts';
import { jobsConfigIn } from './cli-config-jobs.ts';
import { closedFoldersIn } from './cli-config-closed-folders.ts';
import { publicEntriesIn } from './cli-config-public-entries.ts';
import { codeReviewIn } from './cli-config-code-review.ts';
import { redCaseJudgeIn } from './cli-config-red-case-judge.ts';
import { gateJudgeIn } from './cli-config-gate-judge.ts';
import { earlyGatesIn } from './cli-config-early-gates.ts';
import { gateLanesIn } from './cli-config-gate-lanes.ts';
import { lintPartsIn } from './cli-config-lint-parts.ts';
import { commitAllowIn } from './cli-config-commit-allow.ts';
import { warmStartIn } from './cli-config-warm.ts';
import { profilesIn } from './cli-config-profiles.ts';
import { detachedJobsIn } from './cli-config-detached.ts';
import { stageViewsIn } from './cli-config-stage-views.ts';
import { claimWalkIn } from './cli-config-claim-walk.ts';
import { claimsIn } from './cli-config-claims.ts';
import { finishPoolIn } from './cli-config-finish.ts';
import { toolStartsIn } from './cli-config-tool-starts.ts';
import { gateExecutorIn } from './cli-config-gate-executor.ts';
import { requestExecutorIn } from './cli-config-request-executor.ts';
import { faultsIn } from './cli-config-faults.ts';
import { cleanupIn } from './cli-config-cleanup.ts';
import { queueLookIn } from './cli-config-queue-look.ts';
import { stateFileIn } from './cli-config-state-file.ts';
import { finishTailIn } from './cli-config-tail.ts';
import { wipPushIn } from './cli-config-wip.ts';
import { gateReuseIn } from './cli-config-gate-reuse.ts';
import { generatorsIn } from './cli-config-generators.ts';
import { prepareAheadIn } from './cli-config-ahead.ts';
import { startsIn } from './cli-config-starts.ts';
import { roomPoolIn } from './cli-config-pool.ts';
import { startIn } from './cli-config-start.ts';
import { readyBufferIn } from './cli-config-ready.ts';
import { startChecksIn } from './cli-config-start-checks.ts';
import { flowIn } from './cli-config-flow.ts';
import { changeFeedIn } from './cli-config-change-feed.ts';
import { gaugesIn, otelIn } from './cli-config-otel.ts';
import { stallIn } from './cli-config-stall.ts';
import { prLinesIn } from './cli-config-pr-lines.ts';
import { orderSpeedIn } from './cli-config-order-speed.ts';
import { sessionChecksIn } from './cli-config-session-checks.ts';
import { ghBudgetIn } from './cli-config-gh-budget.ts';
import { githubIn } from './cli-config-github.ts';
import { fractionIn, tuningIn, wholeIn } from './cli-config-tuning.ts';
import { shownList, unknownKeysIn } from './cli-config-known-keys.ts';

function stagesOf(root: unknown, problems: string[]): readonly WorkState[] {
  const found = namesIn(root, 'roomPrepareStages', DEFAULT_ROOM_PREPARE_STAGES);
  const known = (found ?? []).flatMap(
    (name) => WORK_STATE_NAMES.find((state) => state === name) ?? [],
  );
  if (known.length === found?.length && new Set(known).size === known.length) return known;
  problems.push('roomPrepareStages');
  return DEFAULT_ROOM_PREPARE_STAGES;
}

function isPattern(source: string): boolean {
  return settleSync(() => new RegExp(source, 'u')).kind === 'ok';
}

function namesOf(
  root: unknown,
  key: string,
  fallback: readonly string[],
  problems: string[],
  accept: (names: readonly string[]) => boolean,
): readonly string[] {
  const found = namesIn(root, key, fallback);
  if (found !== undefined && accept(found)) return found;
  problems.push(key);
  return fallback;
}

function heavyQueueOf(root: unknown, problems: string[]): HeavyQueueConfig {
  const found = isRecord(root) ? root['heavyQueue'] : undefined;
  if (found === undefined) return DEFAULT_HEAVY_QUEUE;
  if (!isRecord(found)) {
    problems.push('heavyQueue');
    return DEFAULT_HEAVY_QUEUE;
  }
  const fallback = DEFAULT_HEAVY_QUEUE;
  const width = wholeIn(found, 'width', fallback.width);
  const shortWidth = wholeIn(found, 'shortWidth', fallback.shortWidth);
  const longGates = namesIn(found, 'longGates', fallback.longGates);
  const slow = wholeIn(found, 'slowWaitMinutes', fallback.slowWaitMinutes);
  const loadLimit = fractionIn(found, 'loadLimit', fallback.loadLimit);
  const stagger = wholeIn(found, 'staggerSeconds', fallback.staggerSeconds, 0);
  const bad = [
    ['width', width],
    ['shortWidth', shortWidth],
    ['longGates', longGates],
    ['slowWaitMinutes', slow],
    ['loadLimit', loadLimit],
    ['staggerSeconds', stagger],
  ].filter(([, value]) => value === undefined);
  problems.push(...bad.map(([key]) => `heavyQueue.${String(key)}`));
  return {
    width: width ?? fallback.width,
    shortWidth: shortWidth ?? fallback.shortWidth,
    longGates: longGates ?? fallback.longGates,
    slowWaitMinutes: slow ?? fallback.slowWaitMinutes,
    loadLimit: loadLimit ?? fallback.loadLimit,
    staggerSeconds: stagger ?? fallback.staggerSeconds,
    ...followWindowIn(found, problems),
    ...prepareWidthIn(found, problems),
    ...shortByCoresIn(found, problems),
    ...machineLoadIn(found, problems),
    ...cpuTargetIn(found, problems),
    ...backgroundAgeIn(found, problems),
    ...queueLookIn(found, problems),
    ...stepsApartIn(found, problems),
    ...keepPlacesIn(found, problems),
  };
}

function healOf(root: unknown, problems: string[]): boolean {
  if (!isRecord(root) || !Object.hasOwn(root, 'healMainClone')) return DEFAULT_HEAL_MAIN_CLONE;
  const found = propertyOf(root, 'healMainClone', isBoolean);
  if (found === undefined) problems.push('healMainClone');
  return found ?? DEFAULT_HEAL_MAIN_CLONE;
}

function sandboxOf(root: unknown, problems: string[]): boolean {
  if (!isRecord(root) || !Object.hasOwn(root, 'sandboxWorkOrders'))
    return DEFAULT_SANDBOX_WORK_ORDERS;
  const found = propertyOf(root, 'sandboxWorkOrders', isBoolean);
  if (found === undefined) problems.push('sandboxWorkOrders');
  return found ?? DEFAULT_SANDBOX_WORK_ORDERS;
}

function permissionPromptsOf(root: unknown, problems: string[]): PermissionPromptsConfig {
  if (!isRecord(root) || !Object.hasOwn(root, 'permissionPrompts')) {
    return DEFAULT_PERMISSION_PROMPTS;
  }
  const section = root['permissionPrompts'];
  if (!isRecord(section)) {
    problems.push('permissionPrompts');
    return DEFAULT_PERMISSION_PROMPTS;
  }
  const grace = wholeIn(section, 'graceSeconds', DEFAULT_PERMISSION_PROMPTS.graceSeconds, 0);
  if (grace === undefined) problems.push('permissionPrompts.graceSeconds');
  return { graceSeconds: grace ?? DEFAULT_PERMISSION_PROMPTS.graceSeconds };
}

function quorumFlagOf(section: Record<string, unknown>, problems: string[]): boolean {
  if (!Object.hasOwn(section, 'questionsToQuorum')) return DEFAULT_QUESTIONS_TO_QUORUM;
  const found = propertyOf(section, 'questionsToQuorum', isBoolean);
  if (found === undefined) problems.push('decide.questionsToQuorum');
  return found ?? DEFAULT_QUESTIONS_TO_QUORUM;
}

function quorumNameOf(
  section: Record<string, unknown>,
  problems: string[],
): Pick<DecideConfig, 'quorum'> {
  if (!Object.hasOwn(section, 'quorum')) return {};
  const found = DECIDE_QUORUM_NAMES.find((name) => name === section['quorum']);
  if (found !== undefined) return { quorum: found };
  problems.push('decide.quorum');
  return {};
}

type DecideFlag = 'checkAsker' | 'checkQuestions' | 'numberQuestions';
const DECIDE_FLAGS: readonly DecideFlag[] = Object.freeze([
  'checkAsker',
  'checkQuestions',
  'numberQuestions',
]);

function decideFlagsIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<DecideConfig, DecideFlag> {
  const on: Partial<Record<DecideFlag, true>> = {};
  for (const key of DECIDE_FLAGS) {
    if (!Object.hasOwn(section, key)) continue;
    const found = section[key];
    if (!isBoolean(found)) problems.push(`decide.${key}`);
    if (found === true) on[key] = true;
  }
  return on;
}

function decideOf(root: unknown, problems: string[]): DecideConfig {
  if (!isRecord(root) || !Object.hasOwn(root, 'decide')) return DEFAULT_DECIDE;
  const section = root['decide'];
  if (!isRecord(section)) {
    problems.push('decide');
    return DEFAULT_DECIDE;
  }
  const names = namesIn(section, 'excludedModels', DEFAULT_DECIDE.excludedModels);
  const valid = names?.every((name) => DECIDE_MODEL_PATTERN.test(name)) === true;
  if (!valid) problems.push('decide.excludedModels');
  const questionsToQuorum = quorumFlagOf(section, problems);
  const every = wholeIn(section, 'unstaffedMinutes', DEFAULT_UNSTAFFED_MINUTES, 0);
  if (every === undefined) problems.push('decide.unstaffedMinutes');
  const quorum = quorumNameOf(section, problems);
  const flags = decideFlagsIn(section, problems);
  return {
    excludedModels: valid ? names : DEFAULT_DECIDE.excludedModels,
    questionsToQuorum,
    ...(every === undefined || every === DEFAULT_UNSTAFFED_MINUTES
      ? {}
      : { unstaffedMinutes: every }),
    ...quorum,
    ...flags,
  };
}

export function decodeConfig(text: string): OpResult<DirectorConfig, UsageError> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) {
    return err(new UsageError({ message: 'the config file is not a JSON object' }));
  }
  const root = parsed.value;
  const problems: string[] = [];
  const text1 = (source: unknown, key: string, label: string): string => {
    const found = propertyOf(source, key, isString);
    if ((found?.trim() ?? '') === '') problems.push(label);
    return found ?? '';
  };
  const list = (source: unknown, key: string): readonly string[] => {
    const found = propertyOf(source, key, isArray);
    const words = (found ?? []).filter(isString);
    if (words.length !== found?.length || words.length === 0) problems.push(key);
    return words;
  };
  const count = (source: unknown, key: string): number => {
    const found = propertyOf(source, key, isNumber);
    if (found === undefined || !Number.isInteger(found) || found < 1) problems.push(key);
    return found ?? 0;
  };
  const slugs = (source: unknown, key: string): readonly string[] | undefined => {
    if (!isRecord(source) || !Object.hasOwn(source, key)) return undefined;
    const found = propertyOf(source, key, isArray);
    const words = (found ?? []).filter(isString);
    const valid =
      words.length === found?.length &&
      words.length > 0 &&
      words.every(isHarnessID) &&
      new Set(words).size === words.length;
    if (!valid) problems.push(key);
    return valid ? words : undefined;
  };
  const jobs = root['jobTasks'];
  const config: DirectorConfig = {
    ...tuningIn(root, problems),
    modelsFile: text1(root, 'modelsFile', 'modelsFile'),
    repositoryFile: text1(root, 'repositoryFile', 'repositoryFile'),
    workOrderTask: text1(root, 'workOrderTask', 'workOrderTask'),
    telemetryCheck: list(root, 'telemetryCheck'),
    telemetrySetup: list(root, 'telemetrySetup'),
    telemetryDoc: text1(root, 'telemetryDoc', 'telemetryDoc'),
    processFolder: text1(root, 'processFolder', 'processFolder'),
    processEntry: text1(root, 'processEntry', 'processEntry'),
    worktreesFolder: text1(root, 'worktreesFolder', 'worktreesFolder'),
    scratchFolder: text1(root, 'scratchFolder', 'scratchFolder'),
    earlierScratchFolders: namesOf(root, 'earlierScratchFolders', [], problems, () => true),
    nxCacheFolder: text1(root, 'nxCacheFolder', 'nxCacheFolder'),
    limitsFile: text1(root, 'limitsFile', 'limitsFile'),
    markersFile: text1(root, 'markersFile', 'markersFile'),
    builtFiles: list(root, 'builtFiles'),
    transitionFiles: list(root, 'transitionFiles'),
    routeFiles: list(root, 'routeFiles'),
    inputsBeforeExecutionFile: text1(
      root,
      'inputsBeforeExecutionFile',
      'inputsBeforeExecutionFile',
    ),
    roundNumberFile: text1(root, 'roundNumberFile', 'roundNumberFile'),
    otelReport: list(root, 'otelReport'),
    workerReport: list(root, 'workerReport'),
    redScope: list(root, 'redScope'),
    cleanRoom: list(root, 'cleanRoom'),
    attemptsFolder: text1(root, 'attemptsFolder', 'attemptsFolder'),
    questionQueue: count(root, 'questionQueue'),
    jobTasks: {
      sweep: text1(jobs, 'sweep', 'jobTasks.sweep'),
      watch: text1(jobs, 'watch', 'jobTasks.watch'),
      polish: text1(jobs, 'polish', 'jobTasks.polish'),
      heal: text1(jobs, 'heal', 'jobTasks.heal'),
      triage: text1(jobs, 'triage', 'jobTasks.triage'),
    },
    selfPaths: list(root, 'selfPaths'),
    heavyQueue: heavyQueueOf(root, problems),
    ...localGatesOf(root, problems),
    ...gateExecutorIn(root, problems),
    ...toolStartsIn(root, problems),
    ...requestExecutorIn(root, problems),
    ...generatorsIn(root, problems),
    ...gateReuseIn(root, problems),
    ...gateJudgeIn(root, problems),
    ...codeReviewIn(root, problems),
    ...redCaseJudgeIn(root, problems),
    ...closedFoldersIn(root, problems),
    ...publicEntriesIn(root, problems),
    ...gateLanesIn(root, problems),
    ...earlyGatesIn(root, problems),
    ...lintPartsIn(root, problems),
    ...commitAllowIn(root, problems),
    healMainClone: healOf(root, problems),
    sandboxWorkOrders: sandboxOf(root, problems),
    permissionPrompts: permissionPromptsOf(root, problems),
    warmStart: warmStartIn(root, problems),
    ...profilesIn(root, problems),
    decide: decideOf(root, problems),
    ...claimWalkIn(root, problems),
    ...stageViewsIn(root, problems),
    ...claimsIn(root, problems),
    ...finishTailIn(root, problems),
    ...wipPushIn(root, problems),
    ...finishPoolIn(root, problems),
    ...faultsIn(root, problems),
    ...cleanupIn(root, problems),
    ...stateFileIn(root, problems),
    ...detachedJobsIn(root, problems),
    intake: intakeConfigOf(root, problems),
    ...jobsConfigIn(root, problems),
    ...cloneCareIn(root, problems),
    ...prepareAheadIn(root, problems),
    ...roomPoolIn(root, problems),
    ...startsIn(root, problems),
    ...readyBufferIn(root, problems),
    ...startChecksIn(root, problems),
    ...startIn(root, problems),
    ...orderSpeedIn(root, problems),
    ...flowIn(root, problems),
    ...changeFeedIn(root, problems),
    ...otelIn(root, problems),
    ...gaugesIn(root, problems),
    ...stallIn(root, problems),
    ...prLinesIn(root, problems),
    ...sessionChecksIn(root, problems),
    ...ghBudgetIn(root, problems),
    ...githubIn(root, problems),
    trustedLogins: namesOf(root, 'trustedLogins', DEFAULT_TRUSTED_LOGINS, problems, () => true),
    preflight: namesOf(root, 'preflight', DEFAULT_PREFLIGHT, problems, (names) => names.length > 0),
    planBase: namesOf(root, 'planBase', DEFAULT_PLAN_BASE, problems, (names) => names.length > 0),
    roomPrepareStages: stagesOf(root, problems),
    frozenPaths: namesOf(
      root,
      'frozenPaths',
      DEFAULT_FROZEN_PATHS,
      problems,
      (names) => names.length > 0 && names.every(isPattern),
    ),
  };
  const harnesses = slugs(root, 'harnesses');
  for (const problem of unknownKeysIn(root)) problems.push(problem);
  return problems.length === 0
    ? ok(harnesses === undefined ? config : { ...config, harnesses })
    : err(new UsageError({ message: `the config file has no valid ${shownList(problems, root)}` }));
}
