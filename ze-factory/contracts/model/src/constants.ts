export const HARNESS_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9-]{0,31}$/u);

export const CODE_HARNESS = 'code';
export const CODE_MODEL = 'none';

export const JOB_NAME_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(?!worker$)[a-z][a-z0-9-]{0,19}$/u,
);

export const WORK_STATE_NAMES = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
  'decide',
] as const);

export const NO_LIMIT = Number.MAX_SAFE_INTEGER;
export const FAILURE_CLASSES = Object.freeze([
  'outage',
  'rate-limited',
  'ambiguous-write',
  'stale',
  'credentials-lost',
  'permission-denied',
  'invalid-transition',
  'unrecognized',
] as const);

export const EXIT = Object.freeze({
  ok: 0,
  check: 1,
  usage: 2,
  declined: 3,
  fault: 4,
  locked: 5,
  selfUpdate: 75,
  resume: 76,
  outage: 77,
  renew: 78,
  interrupted: 130,
} as const);

export const DRY_START_PROBLEM = 'dry-start: ';

export const TICK_MS = 15_000;
export const BEAT_EVERY_MS = 240_000;
export const BEAT_RETRY_MS = 30_000;
export const LEASE_MS = 1_800_000;
export const CHECK_LIMIT_MS = 20_000;
export const KILL_GRACE_MS = 5_000;
export const RETRY_START_EVERY_MS = 300_000;
export const PICK_WAIT_MS = 120_000;
export const ITEM_COOLDOWN_MS = 1_800_000;
export const ITEM_FAILURE_WINDOW_MS = 86_400_000;
export const CAP_DRAIN_MS = 3_600_000;
export const HEAL_EVERY_MS = 3_600_000;
export const POLISH_EVERY_MS = 21_600_000;
export const TEAM_STOP_READ_EVERY_MS = 300_000;
export const TELEMETRY_EVERY_MS = 60_000;
export const TELEMETRY_STALE_MS = 180_000;
export const USAGE_RETRY_MS = 30_000;
export const SWEEP_LOG_WINDOW_MS = 604_800_000;
export const MAX_INPUT_ROUNDS = 5;
export const MAX_GATE_ROUNDS = 3;
export const MAX_PAUSED_ROUNDS = 3;
export const MAX_NUDGES = 2;
export const DEFAULT_BASE_REF = 'origin/main';
export const HOME_FOLDER = '.better-effect/agent-director';
export const HOME_VARIABLE = 'AGENT_DIRECTOR_HOME';
export const RESTART_VARIABLE = 'AGENT_DIRECTOR_RESTART';
export const BAD_COMMIT_VARIABLE = 'AGENT_DIRECTOR_BAD_COMMIT';
export const HANDOVER_VARIABLE = 'AGENT_DIRECTOR_HANDOVER';
export const STATE_VERSION = 4;
export const HEAVY_LANES_FOLDER = '.better-effect/heavy-lanes';
export const SLOT_VARIABLE = 'AGENT_DIRECTOR_SLOT';
export const NO_PUSH_URL = 'no-push://agent-director';
export const CORE_LABELS = Object.freeze({
  owner: 'ad',
  slot: 'ad-slot',
  harness: 'ad-harness',
  instance: 'ad-instance',
  summary: 'ad-summary',
  where: 'where',
} as const);
export const CORE_OWNER = 'agent-director';
export const HOME_FILES = Object.freeze({
  questionScan: 'question-scan.json',
  answer: 'answer.json',
  state: 'state.json',
  stateBackup: 'state.json.bak',
  lock: 'director.lock',
  events: 'events.jsonl',
  stop: 'stop',
  resume: 'resume.json',
  handover: 'supervisor.json',
  recovered: 'recovered.json',
  runsPrivate: 'runs-private',
  bodies: 'bodies',
  etags: 'gh-etags.json',
  keptWorktrees: 'kept-worktrees.txt',
  cleanupPlace: 'cleanup-place.json',
  jobs: 'jobs',
} as const);
export const RUN_FILES = Object.freeze({
  order: 'work-order.json',
  orderText: 'work-order.md',
  schema: 'result.schema.json',
  result: 'result.json',
  resultTemp: 'result.json.tmp',
  inputs: 'inputs',
  bodies: 'bodies',
  logs: 'logs',
  runId: 'run-id',
  refCreated: 'ref-created',
  jobOrder: 'job-order.md',
  scratchFolder: 'scratch-worktrees',
  scratchList: 'scratch-worktrees.jsonl',
  transcript: 'transcript.txt',
  startScreen: 'start-screen.txt',
  ended: 'run-ended.json',
  treeSteps: 'tree-steps.json',
} as const);
export const SLOT_NAME_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9_-]{0,31}$/u);
export const MACHINE_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9-]{0,15}$/u);
export const PREFIX_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9]{0,15}$/u);
