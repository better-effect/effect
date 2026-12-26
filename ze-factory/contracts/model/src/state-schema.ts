import { HARNESS_ID_PATTERN, JOB_NAMES, STATE_VERSION, WORK_STATE_NAMES } from './constants.ts';
import { checkSchema } from './json-schema.ts';
import { RUNNER_HOLD_CAUSES, SLOT_PARK_CAUSES, VENDOR_HOLD_CAUSES } from './hold-record.ts';
import type { HoldBy } from './cooldown.ts';
import type { Answer, DirectorState, Outcome, ReleaseReason } from './model.ts';
import type { SessionState, SlotPhase } from './model.ts';
import { PLAN_TASKS } from './plan-tasks.ts';
import {
  choice,
  flag,
  listOf,
  only,
  orNull,
  orNullRecord,
  record,
  schemaOf,
  text,
  whole,
} from './schema-kit.ts';

const SESSION_STATES = Object.freeze([
  'not-started',
  'ready',
  'cleared',
  'used',
  'needs-person',
  'lost',
] as const satisfies readonly SessionState[]);
const SLOT_PHASES = Object.freeze([
  'free',
  'claimed',
  'ordered',
  'launched',
  'running',
  'finishing',
] as const satisfies readonly SlotPhase[]);
const HOLD_BYS = Object.freeze([
  'sigint',
  'stop-flag',
  'stop-file',
  'sweep-log',
  'cap',
  'breaker',
] as const satisfies readonly HoldBy[]);
const OUTCOMES = Object.freeze([
  'completed',
  'handed-off',
  'blocked',
  'paused',
  'failed',
  'needs-input',
  'ownership-lost',
  'stopped',
] as const satisfies readonly Outcome[]);
const RELEASE_REASONS = Object.freeze([
  'done',
  'handoff',
  'waiting',
  'blocked',
  'stopped',
] as const satisfies readonly ReleaseReason[]);
const SLOT_NAME = '^[a-z][a-z0-9_-]{0,31}$';
const HOLD_SCOPE = '^(runner|vendor:[A-Za-z0-9._-]{1,40}|slot:[a-z][a-z0-9_-]{0,31})$';
const HOLD_RECORD = Object.freeze(
  record({
    scope: { type: 'string', pattern: HOLD_SCOPE },
    cause: choice([...RUNNER_HOLD_CAUSES, ...VENDOR_HOLD_CAUSES, ...SLOT_PARK_CAUSES]),
    since: text(),
    attempt: whole(),
    nextProbeAt: text(),
    probing: flag(),
    evidence: text(),
    escalatedAt: orNull('string'),
  }),
);
const ENVIRONMENT_END = Object.freeze(
  record({ at: text(), cause: text(), issue: whole() }, ['issue']),
);
const HARNESS_ID = HARNESS_ID_PATTERN.source;

const WORKTREE = Object.freeze(
  orNullRecord({
    path: text(),
    name: text(),
    branch: orNull('string'),
    detached: { type: 'boolean' },
    scratch: { type: 'boolean' },
    madeByThisRun: { type: 'boolean' },
  }),
);

const FINISH = Object.freeze(
  record({
    released: { type: 'boolean' },
    worktreeRemoved: { type: 'boolean' },
    tracePosted: { type: 'boolean' },
    cleared: { type: 'boolean' },
  }),
);

const GENERATE_FAILURE = Object.freeze(
  record(
    {
      command: text(),
      tree: text(),
      base: text(),
      output: text(),
      why: text(),
      count: whole(),
      settled: flag(),
    },
    ['settled'],
  ),
);

const STEP_MARK = Object.freeze(record({ step: text(), at: text() }));

const TIMING = Object.freeze(
  record({
    stageSince: orNull('string'),
    round: orNull('integer'),
    roundSentAt: orNull('string'),
    agentMs: whole(),
    gatesMs: whole(),
    heavyWaitMs: whole(),
    refusedGate: orNull('string'),
    steps: listOf(STEP_MARK),
  }),
);

const PLAN_TASK_RECORD = Object.freeze(
  record(
    {
      task: choice(PLAN_TASKS),
      at: text(),
      repairs: whole(),
      base: text(),
      done: listOf(record({ task: choice(PLAN_TASKS), seconds: whole(), repairs: whole() })),
    },
    ['base'],
  ),
);

const RUN = Object.freeze(
  record(
    {
      runId: text(),
      issue: whole(),
      state: choice([...WORK_STATE_NAMES, 'job']),
      pull: orNull('integer'),
      claimRef: text(),
      claimCommentId: orNull('integer'),
      leaseUntil: text(),
      step: text(),
      head: text(),
      worktree: WORKTREE,
      runDir: text(),
      entry: orNull('string'),
      promptSentAt: orNull('string'),
      promptAttempts: whole(),
      rounds: whole(),
      nudges: whole(),
      gateRounds: whole(),
      intakeRounds: whole(),
      infraWaits: whole(),
      infraSeen: listOf(text()),
      progressMarks: listOf(text()),
      inputRepeated: { type: 'boolean' },
      generateFailures: listOf(GENERATE_FAILURE),
      mainMerge: text(),
      orderDigest: text(),
      plainOrderDigest: text(),
      proposal: record(
        {
          head: text(),
          base: text(),
          digest: text(),
          verified: { type: 'boolean' },
          commits: whole(),
        },
        ['commits'],
      ),
      pausedRounds: whole(),
      dialogAnswers: whole(),
      lastActivityAt: orNull('string'),
      outcome: choice([...OUTCOMES, null]),
      effectsDone: whole(),
      finish: FINISH,
      cause: orNull('string'),
      releaseReason: choice([...RELEASE_REASONS, null]),
      phaseAt: text(),
      blockedSince: orNull('string'),
      screenHash: orNull('string'),
      lastWorkingAt: orNull('string'),
      unknownSince: orNull('string'),
      timing: TIMING,
      planTasks: PLAN_TASK_RECORD,
      targetBranch: text(),
      pooledAt: orNull('string'),
    },
    [
      'timing',
      'planTasks',
      'targetBranch',
      'intakeRounds',
      'infraWaits',
      'infraSeen',
      'progressMarks',
      'inputRepeated',
      'generateFailures',
      'mainMerge',
      'proposal',
      'orderDigest',
      'plainOrderDigest',
      'pooledAt',
    ],
    true,
  ),
);

const SESSION = Object.freeze(
  record({
    state: choice(SESSION_STATES),
    clearedAt: orNull('string'),
    startedIn: orNull('string'),
    lastTryAt: orNull('string'),
  }),
);

const SLOT = Object.freeze(
  record(
    {
      slot: { type: 'string', pattern: SLOT_NAME },
      agentId: text(),
      role: choice(['worker', ...JOB_NAMES]),
      harness: { type: 'string', pattern: HARNESS_ID },
      model: text(),
      vendor: text(),
      terminal: orNullRecord({ name: text(), address: text() }),
      session: SESSION,
      phase: choice(SLOT_PHASES),
      run: RUN,
      nextPickAt: orNull('string'),
      runsDone: whole(),
      failedInRow: whole(),
      failedCauses: listOf(text()),
      repeatedCause: orNull('string'),
      stuckInRow: whole(),
    },
    ['failedCauses', 'repeatedCause'],
  ),
);

const CAPS = Object.freeze(
  record({
    only: { type: ['array', 'null'], items: whole() },
    maxItems: orNull('integer'),
    maxItemsPerSlot: orNull('integer'),
    maxMinutes: orNull('integer'),
    maxPrs: orNull('integer'),
  }),
);

const COOLDOWN = Object.freeze(
  record(
    {
      issue: whole(),
      until: text(),
      why: text(),
      failures: whole(),
      failedAt: text(),
      stage: text(),
      director: record({ count: whole(), cause: text(), at: text(), stage: text() }, [
        'at',
        'stage',
      ]),
    },
    ['failedAt', 'stage', 'director'],
  ),
);

export const STATE_SCHEMA = Object.freeze(
  schemaOf(
    record(
      {
        version: only(STATE_VERSION),
        repository: text(),
        mainClone: text(),
        baseRef: text(),
        login: text(),
        machine: text(),
        prefix: text(),
        startId: text(),
        startedAt: text(),
        startSha: text(),
        coreId: orNull('string'),
        caps: CAPS,
        counters: record(
          {
            runs: whole(),
            prsOpened: whole(),
            failedAt: listOf(text()),
            gateFaultsInRow: whole(),
            environmentEnds: listOf(ENVIRONMENT_END),
            gateFaultIssue: whole(),
          },
          ['gateFaultsInRow', 'environmentEnds', 'gateFaultIssue'],
        ),
        cooldowns: listOf(COOLDOWN),
        hold: orNullRecord({ at: text(), by: choice(HOLD_BYS) }),
        sweepLog: record({
          issue: whole(),
          startCommentId: orNull('integer'),
          endCommentId: orNull('integer'),
        }),
        slots: listOf(SLOT),
        holds: listOf(HOLD_RECORD),
      },
      ['holds'],
    ),
  ),
);

export const ANSWER_SCHEMA = Object.freeze(
  schemaOf(
    record({
      version: only(1),
      login: text(),
      machine: text(),
      prefix: text(),
      lines: listOf(
        record(
          {
            harness: { type: 'string', pattern: HARNESS_ID },
            model: text(),
            workers: whole(),
            states: listOf(choice(WORK_STATE_NAMES)),
          },
          ['states'],
        ),
      ),
      jobs: listOf(
        record({
          job: choice(JOB_NAMES),
          harness: { type: 'string', pattern: HARNESS_ID },
          model: text(),
          everyMinutes: whole(),
        }),
      ),
      savedAt: text(),
    }),
  ),
);

export function stateProblems(value: unknown): readonly string[] {
  return checkSchema(STATE_SCHEMA, value);
}

const HOLD_SCHEMA = Object.freeze(schemaOf(HOLD_RECORD));

export interface HoldRepair {
  readonly value: unknown;
  readonly dropped: readonly string[];
}

function holdListOf(value: unknown): readonly unknown[] | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const holds: unknown = Reflect.get(value, 'holds');
  return Array.isArray(holds) ? holds : undefined;
}

export function withoutBadHolds(value: unknown): HoldRepair {
  const holds = holdListOf(value);
  if (holds === undefined || typeof value !== 'object' || value === null) {
    return { value, dropped: [] };
  }
  const dropped: string[] = [];
  const kept = holds.filter((each, at) => {
    const problems = checkSchema(HOLD_SCHEMA, each);
    if (problems.length > 0) dropped.push(`holds/${String(at)}: ${problems[0] ?? 'invalid'}`);
    return problems.length === 0;
  });
  return dropped.length === 0 ? { value, dropped } : { value: { ...value, holds: kept }, dropped };
}

export function answerProblems(value: unknown): readonly string[] {
  return checkSchema(ANSWER_SCHEMA, value);
}

export function isDirectorState(value: unknown): value is DirectorState {
  return stateProblems(value).length === 0;
}

export function isAnswer(value: unknown): value is Answer {
  return answerProblems(value).length === 0;
}
