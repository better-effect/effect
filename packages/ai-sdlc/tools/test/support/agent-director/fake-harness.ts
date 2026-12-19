import { ok } from '@better-effect/kernel';
import { HARNESS_KINDS } from '../../../agent-director/src/model.ts';
import type { HarnessKind, LoginKind } from '../../../agent-director/src/model.ts';
import type { HarnessPort } from '../../../agent-director/src/ports.ts';

export interface HarnessSeed {
  readonly version?: string | null;
  readonly login?: LoginKind;
  readonly models?: readonly string[];
  readonly verified?: boolean;
  readonly modelProof?: RegExp;
  readonly integration?: boolean;
}

interface Constants {
  readonly command: string;
  readonly docs: string;
  readonly keyVariables: readonly string[];
  readonly clearCommand: string;
  readonly exitKeys: readonly (readonly string[])[];
  readonly startArgs: (model: string, slot: string) => readonly string[];
  readonly startEnv: (model: string) => Readonly<Record<string, string>>;
}

const NO_ENV = (): Readonly<Record<string, string>> => ({});
const CONTROL_C_TWICE: readonly (readonly string[])[] = Object.freeze([['ctrl+c', 'ctrl+c']]);

const CONSTANTS: Readonly<Record<HarnessKind, Constants>> = Object.freeze({
  claude: {
    command: 'claude',
    docs: 'https://docs.claude.com/en/docs/claude-code/setup',
    keyVariables: [
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      'CLAUDE_CODE_USE_FOUNDRY',
    ],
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
  },
  codex: {
    command: 'codex',
    docs: 'https://developers.openai.com/codex/cli',
    keyVariables: ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL'],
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
  },
  opencode: {
    command: 'opencode',
    docs: 'https://opencode.ai/docs',
    keyVariables: [
      'OPENROUTER_API_KEY',
      'DEEPSEEK_API_KEY',
      'ZAI_API_KEY',
      'ZHIPU_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
    ],
    clearCommand: '/new',
    exitKeys: [['ctrl+c']],
    startArgs: () => ['--auto'],
    startEnv: (model) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ model }) }),
  },
  grok: {
    command: 'grok',
    docs: 'https://docs.x.ai/docs/grok-cli',
    keyVariables: ['XAI_API_KEY', 'GROK_API_KEY'],
    clearCommand: '/clear',
    exitKeys: CONTROL_C_TWICE,
    startArgs: (model) => ['-m', model, '--always-approve'],
    startEnv: NO_ENV,
  },
});

export const FAKE_VERSION = '1.0.0';

export function fakeHarness(kind: HarnessKind, seed: HarnessSeed = {}): HarnessPort {
  const constants = CONSTANTS[kind];
  const version = seed.version === undefined ? FAKE_VERSION : (seed.version ?? undefined);
  return {
    kind,
    command: constants.command,
    docs: constants.docs,
    keyVariables: constants.keyVariables,
    clearCommand: constants.clearCommand,
    exitKeys: constants.exitKeys,
    verifiedWithHerdr: seed.verified ?? true,
    herdrIntegration: seed.integration ?? true,
    modelProof: seed.modelProof,
    installed: () => async () => Promise.resolve(ok(version)),
    loginKind: () => async () => Promise.resolve(ok(seed.login ?? 'subscription')),
    models: () => async () => Promise.resolve(ok(seed.models ?? [`${kind}-fake-model`])),
    startArgs: constants.startArgs,
    startEnv: constants.startEnv,
  };
}

export function fakeHarnesses(
  seeds: Partial<Record<HarnessKind, HarnessSeed>>,
): readonly HarnessPort[] {
  return HARNESS_KINDS.map((kind) => fakeHarness(kind, seeds[kind]));
}
