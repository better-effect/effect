import { ok } from '@better-effect/kernel';
import type { HarnessID, LoginKind } from '@better-effect/zf-model/internal/model.ts';
import { NO_DENIED } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type { Dialog, HarnessPlugin } from '../contract.ts';
import { fakeTarget, fakeUsage } from './fake-otel.ts';

export interface FakeSeed {
  readonly version?: string | null;
  readonly login?: LoginKind;
  readonly models?: readonly string[];
  readonly verified?: boolean;
  readonly modelProof?: RegExp;
  readonly dialogs?: readonly Dialog[];
  readonly denied?: DeniedVariables;
}

interface Constants {
  readonly displayName: string;
  readonly docs: string;
  readonly loginFix: string;
  readonly keyVariables: readonly string[];
  readonly denied: DeniedVariables;
  readonly dialogs: readonly Dialog[];
  readonly normalize: (model: string) => string;
  readonly proofPrefixes: readonly string[];
  readonly clearCommand: string;
  readonly exitKeys: readonly (readonly string[])[];
  readonly startArgs: (model: string, slot: string) => readonly string[];
  readonly startEnv: (model: string) => Readonly<Record<string, string>>;
}

export const FAKE_HARNESS_IDS = Object.freeze(['claude', 'codex', 'opencode', 'grok'] as const);
export type FakeHarnessID = (typeof FAKE_HARNESS_IDS)[number];
export const FAKE_VERSION = '1.0.0';

const NO_STRINGS: readonly string[] = Object.freeze([]);
const NO_DIALOGS: readonly Dialog[] = Object.freeze([]);
const NO_ENV = (): Readonly<Record<string, string>> => ({});
const CONTROL_C_TWICE: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['ctrl+c', 'ctrl+c']),
]);
const same = (model: string): string => model;
const withoutVendor = (model: string): string => model.slice(model.indexOf('/') + 1);

const CLAUDE_LIKE_DENIED: DeniedVariables = Object.freeze({
  names: Object.freeze([
    'CLAUDECODE',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_SSE_PORT',
  ]),
  prefixes: Object.freeze(['CLAUDE_CODE_']),
});
const CLAUDE_LIKE_DIALOGS: readonly Dialog[] = Object.freeze([
  Object.freeze({
    name: 'trust-folder',
    patterns: Object.freeze([/Do you trust the files in this folder/u]),
    keys: Object.freeze(['enter']),
    when: 'start',
  } satisfies Dialog),
  Object.freeze({
    name: 'bypass-warning',
    patterns: Object.freeze([/Bypass Permissions mode/u, /Yes, I accept/u]),
    keys: Object.freeze(['down', 'enter']),
    when: 'start',
  } satisfies Dialog),
]);

const CONSTANTS: Readonly<Record<FakeHarnessID, Constants>> = Object.freeze({
  claude: Object.freeze<Constants>({
    displayName: 'Claude Code',
    docs: 'https://docs.claude.com/en/docs/claude-code/setup',
    loginFix: 'claude auth login',
    keyVariables: Object.freeze([
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      'CLAUDE_CODE_USE_FOUNDRY',
    ]),
    denied: CLAUDE_LIKE_DENIED,
    dialogs: CLAUDE_LIKE_DIALOGS,
    normalize: same,
    proofPrefixes: Object.freeze(['claude-']),
    clearCommand: '/clear',
    exitKeys: CONTROL_C_TWICE,
    startArgs: (model, slot) => [
      '--model',
      model,
      '--permission-mode',
      'bypassPermissions',
      '-n',
      slot,
    ],
    startEnv: NO_ENV,
  }),
  codex: Object.freeze<Constants>({
    displayName: 'Codex',
    docs: 'https://developers.openai.com/codex/cli',
    loginFix: 'codex login',
    keyVariables: Object.freeze(['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL']),
    denied: NO_DENIED,
    dialogs: NO_DIALOGS,
    normalize: same,
    proofPrefixes: NO_STRINGS,
    clearCommand: '/new',
    exitKeys: CONTROL_C_TWICE,
    startArgs: (model) => [
      '-m',
      model,
      '-c',
      'model_reasoning_effort="high"',
      '--dangerously-bypass-approvals-and-sandbox',
    ],
    startEnv: NO_ENV,
  }),
  opencode: Object.freeze<Constants>({
    displayName: 'OpenCode',
    docs: 'https://opencode.ai/docs',
    loginFix: 'opencode auth login',
    keyVariables: Object.freeze([
      'OPENROUTER_API_KEY',
      'DEEPSEEK_API_KEY',
      'ZAI_API_KEY',
      'ZHIPU_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
    ]),
    denied: NO_DENIED,
    dialogs: NO_DIALOGS,
    normalize: withoutVendor,
    proofPrefixes: NO_STRINGS,
    clearCommand: '/new',
    exitKeys: Object.freeze([Object.freeze(['ctrl+c'])]),
    startArgs: () => ['--auto'],
    startEnv: (model) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ model }) }),
  }),
  grok: Object.freeze<Constants>({
    displayName: 'Grok',
    docs: 'https://docs.x.ai/docs/grok-cli',
    loginFix: 'grok login',
    keyVariables: Object.freeze(['XAI_API_KEY', 'GROK_API_KEY']),
    denied: NO_DENIED,
    dialogs: NO_DIALOGS,
    normalize: same,
    proofPrefixes: NO_STRINGS,
    clearCommand: '/clear',
    exitKeys: CONTROL_C_TWICE,
    startArgs: (model) => ['-m', model, '--always-approve'],
    startEnv: NO_ENV,
  }),
});

function constantsOf(id: HarnessID): Constants {
  const known = FAKE_HARNESS_IDS.find((each) => each === id);
  return known === undefined
    ? {
        displayName: id,
        docs: `https://example.test/${id}`,
        loginFix: `${id} login`,
        keyVariables: [],
        denied: NO_DENIED,
        dialogs: [],
        normalize: same,
        proofPrefixes: [],
        clearCommand: '/clear',
        exitKeys: CONTROL_C_TWICE,
        startArgs: (model) => ['-m', model],
        startEnv: NO_ENV,
      }
    : CONSTANTS[known];
}

export function fakeHarness(id: HarnessID, seed: FakeSeed = {}): HarnessPlugin {
  const constants = constantsOf(id);
  const version = seed.version === undefined ? FAKE_VERSION : (seed.version ?? undefined);
  return {
    id,
    displayName: constants.displayName,
    install: {
      command: id,
      docs: constants.docs,
      installed: () => async () => Promise.resolve(ok(version)),
    },
    auth: {
      loginKind: () => async () => Promise.resolve(ok(seed.login ?? 'subscription')),
      loginFix: constants.loginFix,
      keyVariables: constants.keyVariables,
      deniedVariables: seed.denied ?? constants.denied,
    },
    models: {
      list: () => async () => Promise.resolve(ok(seed.models ?? [`${id}-fake-model`])),
      normalize: constants.normalize,
      proof:
        seed.modelProof === undefined
          ? undefined
          : { line: seed.modelProof, prefixes: constants.proofPrefixes },
    },
    session: {
      startCommand: ({ model, slot }) => [id, ...constants.startArgs(model, slot)],
      startEnv: constants.startEnv,
      dialogs: seed.dialogs ?? constants.dialogs,
      exitKeys: constants.exitKeys,
      reportsStatus: seed.verified ?? true,
      startNotice: undefined,
    },
    clear: { command: constants.clearCommand },
    telemetry: fakeTarget(id, constants.displayName),
    usage: fakeUsage(id),
  };
}

export function fakeHarnesses(
  seeds: Partial<Record<HarnessID, FakeSeed>>,
): readonly HarnessPlugin[] {
  return FAKE_HARNESS_IDS.map((id) => fakeHarness(id, seeds[id]));
}
