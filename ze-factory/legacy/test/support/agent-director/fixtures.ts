import type {
  IssueSnapshot,
  ItemSnapshot,
  ResultFile,
  WorkOrder,
} from '../../../agent-director/src/documents.ts';
import {
  BEAT_EVERY_MS,
  DEFAULT_BASE_REF,
  ITEM_COOLDOWN_MS,
  LEASE_MS,
  PICK_WAIT_MS,
  HEAL_EVERY_MS,
  POLISH_EVERY_MS,
} from '../../../agent-director/src/model.ts';
import type {
  Answer,
  DirectorConfig,
  DirectorState,
  Flags,
  Knowledge,
  Limits,
  RetryBudget,
  RunRecord,
  SlotRecord,
  StartPlan,
  VendorPolicy,
} from '../../../agent-director/src/model.ts';
import type { Claimed } from '../../../agent-director/src/claim-types.ts';
import { deniedOfFactories, programLookup } from '../../../agent-director/src/cli-harnesses.ts';
import type { ProgramLookup } from '../../../agent-director/src/host-vocabulary.ts';

export const KNOWN_PROGRAMS: ProgramLookup = programLookup(deniedOfFactories().ids);
export const SAMPLE_TIME = Date.UTC(2026, 11, 18, 10, 0, 0);
export const SAMPLE_ISO = '2026-12-18T10:00:00Z';
export const SAMPLE_SHA = 'b'.repeat(40);
export const SAMPLE_REPOSITORY = 'better-effect/effect';
export const SAMPLE_MAIN_CLONE = '/work/effect';
export const SAMPLE_SLOT = 'mbp-worker-1';
export const SAMPLE_AGENT = 'octo/mbp/mbp-worker-1';
export const SAMPLE_RUN = 'octo/mbp/mbp-worker-1@20261218T100000Z';
export const SAMPLE_RUN_DIR = `${SAMPLE_MAIN_CLONE}/.git/scratch/${SAMPLE_RUN}`;
export const SAMPLE_ISSUE = 3562;
export const SAMPLE_MODEL = 'claude-sonnet-5-5';
export const SAMPLE_SWEEP_LOG = 900;

export function sampleConfig(): DirectorConfig {
  return {
    modelsFile: 'process/models.md',
    repositoryFile: 'process/repository.md',
    workOrderTask: 'process/tasks/work-a-work-order.md',
    telemetryCheck: ['bash', 'telemetry.sh', '--check'],
    telemetrySetup: ['bash', 'telemetry.sh'],
    telemetryDoc: 'process/telemetry.md',
    processFolder: 'process',
    processEntry: 'ENTRY.md',
    worktreesFolder: '.worktrees',
    scratchFolder: 'scratch',
    nxCacheFolder: '.nx/cache',
    limitsFile: 'process/limits.md',
    markersFile: 'process/markers.md',
    transitionFiles: ['process/transitions.md', 'process/transitions-merge.md'],
    routeFiles: ['process/routes/by-state.md'],
    inputsBeforeExecutionFile: 'process/inputs.md',
    roundNumberFile: 'process/round.md',
    otelReport: ['node', 'otel.ts'],
    workerReport: ['node', 'worker.ts'],
    redScope: ['node', 'red-scope.ts'],
    cleanRoom: ['node', 'clean-room.ts'],
    attemptsFolder: 'attempts',
    questionQueue: 730,
    jobTasks: {
      sweep: 'process/tasks/sweep.md',
      watch: 'process/tasks/watch.md',
      polish: 'process/tasks/polish.md',
      heal: 'process/tasks/heal.md',
    },
    selfPaths: ['tools/agent-director', 'tools/pick'],
  };
}

export function sampleFlags(patch: Partial<Flags> = {}): Flags {
  return {
    help: false,
    setup: false,
    dryRun: false,
    once: false,
    anyReviewer: false,
    status: false,
    stop: undefined,
    checkCore: false,
    first: [],
    only: undefined,
    states: undefined,
    jobs: [],
    hc: undefined,
    space: undefined,
    baseRef: DEFAULT_BASE_REF,
    config: undefined,
    maxItems: undefined,
    maxItemsPerSlot: undefined,
    maxMinutes: undefined,
    maxPrs: undefined,
    ...patch,
  };
}

export function sampleVendorPolicy(): VendorPolicy {
  return {
    vendorOf: (model) => model.split('-')[0],
    sameVendorReviewers: [],
    planReviewerOf: (authorVendor) => (authorVendor === 'claude' ? 'gpt' : 'claude'),
  };
}

export function sampleAnswer(patch: Partial<Answer> = {}): Answer {
  return {
    version: 1,
    login: 'octo',
    machine: 'mbp',
    prefix: 'mbp',
    lines: [{ harness: 'claude', model: SAMPLE_MODEL, workers: 1 }],
    jobs: [],
    savedAt: SAMPLE_ISO,
    ...patch,
  };
}

export function samplePlan(patch: Partial<StartPlan> = {}): StartPlan {
  return {
    flags: sampleFlags(),
    config: sampleConfig(),
    mainClone: SAMPLE_MAIN_CLONE,
    repository: SAMPLE_REPOSITORY,
    login: 'octo',
    core: ['hc'],
    answer: sampleAnswer(),
    report: { telemetry: true },
    vendorPolicy: sampleVendorPolicy(),
    coreDouble: false,
    space: undefined,
    ...patch,
  };
}

function budgetOf(each: number): RetryBudget {
  return {
    outage: each,
    'rate-limited': each,
    'ambiguous-write': each,
    stale: each,
    'credentials-lost': each,
    'permission-denied': each,
    'invalid-transition': each,
    unrecognized: each,
  };
}

export function sampleLimits(patch: Partial<Limits> = {}): Limits {
  return {
    lease: LEASE_MS,
    beat: BEAT_EVERY_MS,
    silence: 300_000,
    hungTool: 900_000,
    hungModel: 1_200_000,
    silentRun: 1_800_000,
    activeRun: 7_200_000,
    breaker: 1_800_000,
    sweep: 300_000,
    watch: 900_000,
    heal: HEAL_EVERY_MS,
    polish: POLISH_EVERY_MS,
    itemCooldown: ITEM_COOLDOWN_MS,
    pickWait: PICK_WAIT_MS,
    wipPlan: 15,
    wipCode: 10,
    retry: budgetOf(3),
    ...patch,
  };
}

export function sampleKnowledge(patch: Partial<Knowledge> = {}): Knowledge {
  return {
    limits: sampleLimits(),
    limitsText: '',
    transitions: [],
    markerTexts: new Map<string, string>(),
    ...patch,
  };
}

export function sampleRun(patch: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: SAMPLE_RUN,
    issue: SAMPLE_ISSUE,
    state: 'plan',
    pull: null,
    claimRef: `claim/plan-${String(SAMPLE_ISSUE)}`,
    claimCommentId: 1000,
    leaseUntil: '2026-12-18T10:30:00Z',
    step: 'claim-an-item',
    head: SAMPLE_SHA,
    worktree: null,
    runDir: SAMPLE_RUN_DIR,
    entry: null,
    promptSentAt: null,
    promptAttempts: 0,
    rounds: 0,
    nudges: 0,
    gateRounds: 0,
    pausedRounds: 0,
    dialogAnswers: 0,
    lastActivityAt: null,
    outcome: null,
    effectsDone: 0,
    finish: { released: false, worktreeRemoved: false, tracePosted: false, cleared: false },
    cause: null,
    releaseReason: null,
    phaseAt: SAMPLE_ISO,
    blockedSince: null,
    screenHash: null,
    lastWorkingAt: null,
    unknownSince: null,
    ...patch,
  };
}

export function sampleSlot(patch: Partial<SlotRecord> = {}): SlotRecord {
  return {
    slot: SAMPLE_SLOT,
    agentId: SAMPLE_AGENT,
    role: 'worker',
    harness: 'claude',
    model: SAMPLE_MODEL,
    vendor: 'claude',
    terminal: { name: SAMPLE_SLOT, address: 't1' },
    session: {
      state: 'ready',
      clearedAt: null,
      startedIn: 'server-1',
      lastTryAt: null,
    },
    phase: 'free',
    run: null,
    nextPickAt: null,
    runsDone: 0,
    failedInRow: 0,
    stuckInRow: 0,
    ...patch,
  };
}

export function sampleState(patch: Partial<DirectorState> = {}): DirectorState {
  return {
    version: 2,
    repository: SAMPLE_REPOSITORY,
    mainClone: SAMPLE_MAIN_CLONE,
    baseRef: DEFAULT_BASE_REF,
    login: 'octo',
    machine: 'mbp',
    prefix: 'mbp',
    startId: 'octo/mbp@20261218T100000Z',
    startedAt: SAMPLE_ISO,
    startSha: SAMPLE_SHA,
    coreId: 'server-1',
    caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
    counters: { runs: 0, prsOpened: 0, failedAt: [] },
    cooldowns: [],
    hold: null,
    sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: null, endCommentId: null },
    slots: [sampleSlot()],
    ...patch,
  };
}

export function sampleIssue(patch: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    number: SAMPLE_ISSUE,
    restId: 4_000_000,
    title: 'agent-director: pnpm contribute',
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}`,
    state: 'open',
    labels: ['state:plan'],
    body: 'The body of the item.',
    createdAt: SAMPLE_ISO,
    assignees: [],
    ...patch,
  };
}

export function sampleSnapshot(patch: Partial<ItemSnapshot> = {}): ItemSnapshot {
  return {
    issue: sampleIssue(),
    issueComments: [],
    pull: undefined,
    pullComments: [],
    blockers: [],
    claimRefs: [],
    readAt: SAMPLE_TIME,
    ...patch,
  };
}

export function sampleClaimed(patch: Partial<Claimed> = {}): Claimed {
  return {
    slot: SAMPLE_SLOT,
    runId: SAMPLE_RUN,
    runDir: SAMPLE_RUN_DIR,
    issue: SAMPLE_ISSUE,
    state: 'plan',
    pull: undefined,
    claimRef: `claim/plan-${String(SAMPLE_ISSUE)}`,
    claimCommentId: 1000,
    snapshot: sampleSnapshot(),
    independence: null,
    continues: undefined,
    ...patch,
  };
}

export function sampleOrder(patch: Partial<WorkOrder> = {}): WorkOrder {
  return {
    version: 1,
    runId: SAMPLE_RUN,
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    vendor: 'claude',
    repository: SAMPLE_REPOSITORY,
    mainClone: SAMPLE_MAIN_CLONE,
    mainSha: SAMPLE_SHA,
    issue: {
      number: SAMPLE_ISSUE,
      title: 'agent-director: pnpm contribute',
      url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}`,
    },
    state: 'plan',
    round: null,
    pull: null,
    worktree: {
      path: `${SAMPLE_MAIN_CLONE}/.worktrees/plan-${String(SAMPLE_ISSUE)}`,
      branch: `issue-${String(SAMPLE_ISSUE)}`,
      detached: false,
      baseSha: SAMPLE_SHA,
    },
    runDir: SAMPLE_RUN_DIR,
    resultFile: `${SAMPLE_RUN_DIR}/result.json`,
    resultSchema: `${SAMPLE_RUN_DIR}/result.schema.json`,
    entry: { kind: 'route', path: 'process/routes/in-plan.md', line: 'the first line' },
    facts: {
      stageLabel: 'state:plan',
      newestMarker: null,
      mergeState: null,
      failedChecks: [],
      runningChecks: 0,
      frozenSha: null,
      independence: null,
      blockers: [],
      continues: null,
    },
    inputs: [{ name: 'issue', path: `${SAMPLE_RUN_DIR}/inputs/issue.md`, what: 'the issue body' }],
    allowedEffects: ['push', 'comment', 'swap-state-label'],
    limits: { inputRounds: 5, gateRounds: 3 },
    rules: ['Work only in the worktree.'],
    ...patch,
  };
}

export function sampleResult(patch: Partial<ResultFile> = {}): ResultFile {
  return {
    version: 1,
    runId: SAMPLE_RUN,
    outcome: 'completed',
    releaseReason: 'done',
    step: 'plan-ready',
    summary: 'The plan is written.',
    effects: [],
    trace: { read: [], offPath: [] },
    ...patch,
  };
}
