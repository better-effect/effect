import type {
  IssueSnapshot,
  ItemSnapshot,
  ResultFile,
  WorkOrder,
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
  Usage,
  VendorPolicy,
} from '@better-effect/zf-model';
import {
  BEAT_EVERY_MS,
  CAP_DRAIN_MS,
  DEFAULT_BASE_REF,
  DEFAULT_HEAL_MAIN_CLONE,
  DEFAULT_SANDBOX_WORK_ORDERS,
  DEFAULT_HEAVY_QUEUE,
  ITEM_COOLDOWN_MS,
  ITEM_FAILURE_WINDOW_MS,
  LEASE_MS,
  PICK_WAIT_MS,
  HEAL_EVERY_MS,
  POLISH_EVERY_MS,
  reportedUsage,
} from '@better-effect/zf-model';

const KNOWN_IDS: readonly string[] = Object.freeze(['claude', 'codex', 'opencode', 'grok']);

export const KNOWN_PROGRAMS = (program: string): string | undefined =>
  KNOWN_IDS.find((id) => id === program);
export const SAMPLE_TIME = 1797588000000;
export const SAMPLE_ISO = '2026-12-18T10:00:00Z';
export const SAMPLE_SHA = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
export const SAMPLE_REPOSITORY = 'better-effect/effect';
export const SAMPLE_MAIN_CLONE = '/work/effect';
export const SAMPLE_SLOT = 'mbp-worker-1';
export const SAMPLE_AGENT = 'octo/mbp/mbp-worker-1';
export const SAMPLE_RUN = 'octo/mbp/mbp-worker-1@20261218T100000Z';
export const SAMPLE_RUN_DIR = `${SAMPLE_MAIN_CLONE}/.git/scratch/${SAMPLE_RUN}`;
export const SAMPLE_ISSUE = 3562;
export const SAMPLE_MODEL = 'claude-sonnet-5-5';
export const SAMPLE_SWEEP_LOG = 900;
export const SAMPLE_PRICE_DATE = '2026-12-21';

export function sampleConfig(patch: Partial<DirectorConfig> = {}): DirectorConfig {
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
    builtFiles: ['dist/index.js'],
    limitsFile: 'process/limits.md',
    markersFile: 'process/markers.md',
    transitionFiles: ['process/transitions.md', 'process/transitions-merge.md'],
    routeFiles: ['process/routes/by-state.md'],
    inputsBeforeExecutionFile: 'process/inputs.md',
    roundNumberFile: 'process/round.md',
    otelReport: ['node', 'otel.ts'],
    workerReport: ['node', 'worker.ts'],
    redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
    cleanRoom: ['node', 'clean-room.ts'],
    attemptsFolder: 'attempts',
    questionQueue: 730,
    jobTasks: {
      sweep: 'process/tasks/sweep.md',
      watch: 'process/tasks/watch.md',
      polish: 'process/tasks/polish.md',
      heal: 'process/tasks/heal.md',
    },
    selfPaths: ['agent-director', 'pick'],
    heavyQueue: DEFAULT_HEAVY_QUEUE,
    healMainClone: DEFAULT_HEAL_MAIN_CLONE,
    sandboxWorkOrders: DEFAULT_SANDBOX_WORK_ORDERS,
    ...patch,
  };
}

export function sampleUsage(tokens: number, cost: number): Usage {
  return reportedUsage(
    { tokensIn: tokens, tokensCached: 0, tokensOut: 0 },
    cost,
    SAMPLE_PRICE_DATE,
  );
}

export function sampleFlags(patch: Partial<Flags> = {}): Flags {
  return {
    help: false,
    setup: false,
    dryRun: false,
    once: false,
    anyReviewer: false,
    allowUnpriced: false,
    status: false,
    stop: undefined,
    checkCore: false,
    report: false,
    sinceHours: undefined,
    first: [],
    only: undefined,
    states: undefined,
    jobs: [],
    hostCommand: undefined,
    placement: undefined,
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
    placement: undefined,
    pricesChecked: SAMPLE_PRICE_DATE,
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
    itemFailureWindow: ITEM_FAILURE_WINDOW_MS,
    capDrain: CAP_DRAIN_MS,
    pickWait: PICK_WAIT_MS,
    providerWait: 7_200_000,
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

const QUIET_COUNTS = Object.freeze({
  promptAttempts: 0,
  rounds: 0,
  nudges: 0,
  gateRounds: 0,
  pausedRounds: 0,
  dialogAnswers: 0,
  effectsDone: 0,
});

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
    ...QUIET_COUNTS,
    promptSentAt: null,
    lastActivityAt: null,
    outcome: null,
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
    version: 3,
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
