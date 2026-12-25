import { fakeClock } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { CheckDeps, CheckInput } from '../../src/checks.ts';
import type { HarnessID, PullSnapshot, StartChecksConfig } from '@better-effect/zf-model';
import type { ConfigFinding } from '@better-effect/zf-ports';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import {
  fakeGit,
  FAKE_SHA,
  FULL_DOC,
  fakeExec,
  fakeTracker,
  sampleConfig,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
} from '@better-effect/zf-testkit';
import type { FakeGit, ExecRule, FakeExec, FakeTracker } from '@better-effect/zf-testkit';
import { FAKE_HARNESS_IDS, fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import type { FakeSeed } from '@better-effect/zf-harness-contract/testkit';
import { coreGaps, gapsOf, herdrHost } from '@better-effect/zf-session-host-herdr';
import type { CoreContract } from '@better-effect/zf-session-host-herdr';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';

export const POLICY_TEXT = [
  '# Repository config: the models',
  '',
  '- The plan model: `claude-opus-5-5`.',
  '- The author model of RED and GREEN: `claude-sonnet-5-5`.',
  '- The review model: `gpt-6-luna`, with reasoning effort `high`. A person may choose another GPT model that the harness lists for a line in the questions of the start. A model does not start or wake another GPT model by itself.',
  '- Every model may take every state. No model has a tier.',
  '- The fallback reviewers are Grok and DeepSeek.',
  '- A plan that an OpenAI model wrote goes to a Claude plan reviewer.',
  '- The team uses no Gemini.',
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai. A model id with another start has no vendor here: ask a person before you review.',
  '- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model. Never review your own work still holds.',
].join('\n');

export const FULL_SCHEMA: unknown = FULL_DOC;

export const BASE = 'origin/main';
export const STUB_CORE_VERSION = '0.0.0-stub';
export const TELEMETRY_COMMAND: readonly string[] = Object.freeze([
  'bash',
  'telemetry.sh',
  '--check',
]);

export interface WorldOverrides {
  readonly dryRun?: boolean;
  readonly coreDouble?: boolean;
  readonly coreVersion?: string;
  readonly baseRef?: string;
  readonly status?: readonly string[];
  readonly head?: string;
  readonly mainConfig?: readonly ConfigFinding[];
  readonly baseSha?: string | null;
  readonly files?: Readonly<Record<string, string>>;
  readonly harnesses?: Partial<Record<HarnessID, FakeSeed>>;
  readonly telemetry?: ExecRule['output'];
  readonly telemetryRuns?: readonly ExecRule['output'][];
  readonly telemetrySetup?: Pick<ExecRule, 'output' | 'error'>;
  readonly contract?: CoreContract;
  readonly canWrite?: boolean;
  readonly sweepLog?: number;
  readonly pulls?: readonly PullSnapshot[];
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface World {
  readonly clock: FakeClock;
  readonly core: FakeSessionHost;
  readonly git: FakeGit;
  readonly tracker: FakeTracker;
  readonly exec: FakeExec;
  readonly input: CheckInput;
  readonly deps: CheckDeps;
  readonly harnesses: readonly HarnessPlugin[];
}

function coreOf(over: WorldOverrides): FakeSessionHost {
  return fakeSessionHost({
    ...(over.contract === undefined ? {} : { gaps: gapsOf(coreGaps(over.contract)) }),
    ...(over.coreVersion === undefined && over.coreDouble !== true
      ? {}
      : { version: over.coreVersion ?? STUB_CORE_VERSION }),
  });
}

function gitOf(over: WorldOverrides, baseRef: string): FakeGit {
  const config = sampleConfig();
  return fakeGit({
    ...(over.head === undefined ? {} : { head: over.head }),
    status: over.status ?? [],
    ...(over.mainConfig === undefined
      ? {}
      : { configFindings: { [SAMPLE_MAIN_CLONE]: over.mainConfig } }),
    remote: over.baseSha === null ? {} : { [baseRef]: over.baseSha ?? FAKE_SHA },
    files: over.files ?? {
      [`${baseRef}:${config.modelsFile}`]: POLICY_TEXT,
      [`${baseRef}:${config.workOrderTask}`]: 'work order task',
    },
  });
}

export const SHORT_CHECKS: StartChecksConfig = {
  limitSeconds: 20,
  fetchSeconds: 20,
  telemetrySeconds: 20,
  retries: 0,
};

const ANY_TEXT = /\S/u;

function harnessesOf(over: WorldOverrides): readonly HarnessPlugin[] {
  const seeds: Record<HarnessID, FakeSeed> = {
    claude: { models: ['claude-sonnet-5-5', 'claude-opus-5-5'], modelProof: ANY_TEXT },
    codex: { models: ['gpt-6-luna'], modelProof: ANY_TEXT },
    opencode: { version: null, modelProof: ANY_TEXT },
    grok: { version: null, modelProof: ANY_TEXT },
  };
  return fakeHarnesses(
    Object.fromEntries(
      FAKE_HARNESS_IDS.map((kind) => [kind, { ...seeds[kind], ...over.harnesses?.[kind] }]),
    ),
  );
}

function inputOf(over: WorldOverrides, baseRef: string): CheckInput {
  return {
    mainClone: SAMPLE_MAIN_CLONE,
    baseRef,
    repository: SAMPLE_REPOSITORY,
    dryRun: over.dryRun ?? false,
    coreDouble: over.coreDouble ?? false,
    config: { ...sampleConfig(), startChecks: SHORT_CHECKS },
    env: over.env ?? {},
  };
}

export function world(over: WorldOverrides = {}): World {
  const clock = fakeClock({ now: Date.UTC(2026, 11, 18, 10, 0, 0), sleep: 'virtual' });
  const baseRef = over.baseRef ?? BASE;
  const core = coreOf(over);
  const git = gitOf(over, baseRef);
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      canWrite: over.canWrite ?? true,
      ...(over.sweepLog === undefined ? {} : { sweepLog: over.sweepLog }),
      ...(over.pulls === undefined ? {} : { pulls: over.pulls }),
    },
    clock,
  );
  const exec = fakeExec([
    {
      match: [...TELEMETRY_COMMAND],
      output: over.telemetry ?? { stdout: 'OK   logs\n' },
      ...(over.telemetryRuns === undefined
        ? {}
        : { outputs: over.telemetryRuns.map((run) => run ?? {}) }),
    },
    {
      match: ['bash', 'telemetry.sh'],
      output: { stdout: 'changed: Codex\n' },
      ...over.telemetrySetup,
    },
  ]);
  const harnesses = harnessesOf(over);
  return {
    clock,
    core,
    git,
    tracker,
    exec,
    harnesses,
    input: inputOf(over, baseRef),
    deps: { core, host: herdrHost, tracker, git, exec, harnesses: () => harnesses },
  };
}
