import { ok } from '@better-effect/kernel';
import type { HarnessID, LoginKind, DeniedVariables } from '@better-effect/zf-model';
import { NO_DENIED } from '@better-effect/zf-model';
import { NO_BARE } from '../contract.ts';
import type {
  DenyPrompt,
  Dialog,
  HarnessPlace,
  HarnessPlugin,
  PlaceKeyKind,
  SandboxSupport,
} from '../contract.ts';
import type { InputBoxShape } from '../input-box.ts';
import { inputBoxPart } from '../input-box.ts';
import { addDirsOf, rootWordsOf } from '../place.ts';
import { fakeTarget, fakeUsage } from './fake-otel.ts';

export interface FakeSeed {
  readonly binary?: string;
  readonly processNames?: readonly string[];
  readonly version?: string | null;
  readonly login?: LoginKind;
  readonly models?: readonly string[];
  readonly verified?: boolean;
  readonly modelProof?: RegExp;
  readonly dialogs?: readonly Dialog[];
  readonly denyPrompts?: readonly DenyPrompt[];
  readonly denied?: DeniedVariables;
  readonly placeKeyFiles?: (root: string) => readonly string[];
  readonly placeKeyKind?: (text: string) => PlaceKeyKind;
  readonly inputBox?: InputBoxShape;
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
  readonly exitKeys: readonly (readonly string[])[];
  readonly sandbox: SandboxSupport;
  readonly startArgs: (model: string, slot: string, place: HarnessPlace) => readonly string[];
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
    denied: NO_DENIED,
    dialogs: NO_DIALOGS,
    normalize: same,
    proofPrefixes: Object.freeze(['claude-']),
    exitKeys: CONTROL_C_TWICE,
    sandbox: 'none',
    startArgs: (model, slot, place) => [
      '--model',
      model,
      '--permission-mode',
      'bypassPermissions',
      '-n',
      slot,
      ...addDirsOf(place),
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
    exitKeys: CONTROL_C_TWICE,
    sandbox: 'writes-confined',
    startArgs: (model, _slot, place) => [
      '-m',
      model,
      '-c',
      'model_reasoning_effort="high"',
      ...rootWordsOf(place, '-C'),
      ...(place.confine
        ? ['--sandbox', 'workspace-write', '--ask-for-approval', 'never', ...addDirsOf(place)]
        : ['--dangerously-bypass-approvals-and-sandbox']),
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
    exitKeys: Object.freeze([Object.freeze(['ctrl+c'])]),
    sandbox: 'none',
    startArgs: (_model, _slot, place) => ['--auto', '--standalone', ...rootWordsOf(place)],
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
    exitKeys: CONTROL_C_TWICE,
    sandbox: 'none',
    startArgs: (model, _slot, place) => [
      '-m',
      model,
      '--always-approve',
      ...rootWordsOf(place, '--cwd'),
    ],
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
        exitKeys: CONTROL_C_TWICE,
        sandbox: 'none',
        startArgs: (model) => ['-m', model],
        startEnv: NO_ENV,
      }
    : CONSTANTS[known];
}

function authOf(seed: FakeSeed, constants: Constants, binary: string): HarnessPlugin['auth'] {
  return {
    loginKind: () => async () => Promise.resolve(ok(seed.login ?? 'subscription')),
    loginFix: seed.binary === undefined ? constants.loginFix : `${binary} login`,
    keyVariables: constants.keyVariables,
    deniedVariables: seed.denied ?? constants.denied,
    placeKeyFiles: seed.placeKeyFiles ?? (() => []),
    placeKeyKind: seed.placeKeyKind ?? (() => 'clean'),
  };
}

export function fakeHarness(id: HarnessID, seed: FakeSeed = {}): HarnessPlugin {
  const constants = constantsOf(id);
  const version = seed.version === undefined ? FAKE_VERSION : (seed.version ?? undefined);
  const binary = seed.binary ?? id;
  return {
    id,
    displayName: constants.displayName,
    install: {
      binary,
      docs: constants.docs,
      installed: () => async () => Promise.resolve(ok(version)),
    },
    auth: authOf(seed, constants, binary),
    models: {
      list: () => async () => Promise.resolve(ok(seed.models ?? [`${id}-fake-model`])),
      normalize: constants.normalize,
      proof:
        seed.modelProof === undefined
          ? undefined
          : { line: seed.modelProof, prefixes: constants.proofPrefixes },
    },
    session: {
      startCommand: ({ model, slot, place }) => [
        binary,
        ...constants.startArgs(model, slot, place),
      ],
      startEnv: constants.startEnv,
      dialogs: seed.dialogs ?? constants.dialogs,
      denyPrompts: seed.denyPrompts ?? [],
      exitKeys: constants.exitKeys,
      reportsStatus: seed.verified ?? true,
      sandbox: constants.sandbox,
      startNotice: undefined,
      bare: NO_BARE,
      ...inputBoxPart(seed.inputBox),
    },
    telemetry: fakeTarget(id, constants.displayName, binary),
    usage: fakeUsage(id, seed.processNames ?? [binary]),
  };
}

export function fakeHarnesses(
  seeds: Partial<Record<HarnessID, FakeSeed>>,
): readonly HarnessPlugin[] {
  return FAKE_HARNESS_IDS.map((id) => fakeHarness(id, seeds[id]));
}
