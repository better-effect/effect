import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, propertyOf, isBoolean, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { StateError } from '../errors.ts';
import type { LoginKind } from '../model.ts';
import type { Exec, HarnessPort } from '../ports.ts';
import { tried, valueOp } from '../try-op.ts';
import { ANY_LINE, EXIT_TWICE, noEnv, outputOf, portOf } from './shared.ts';

export const CLAUDE_DOCS = 'https://code.claude.com/docs/en/setup';
export const CLAUDE_KEY_VARIABLES: readonly string[] = Object.freeze([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
]);

export function claudeLoginKind(stdout: string): LoginKind {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'unknown';
  const status = parsed.value;
  if (propertyOf(status, 'loggedIn', isBoolean) !== true) return 'none';
  return propertyOf(status, 'authMethod', isString) === 'claude.ai' &&
    propertyOf(status, 'apiProvider', isString) === 'firstParty'
    ? 'subscription'
    : 'api-key';
}

export type SettingsKind = 'clean' | 'key' | 'unreadable';

function isSet(value: unknown): boolean {
  return isString(value) && value.trim() !== '';
}

export function claudeSettingsKind(text: string | undefined): SettingsKind {
  if (text === undefined) return 'clean';
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'unreadable';
  const env = parsed.value['env'];
  const named = isRecord(env) && CLAUDE_KEY_VARIABLES.some((name) => isSet(env[name]));
  return named || isSet(parsed.value['apiKeyHelper']) ? 'key' : 'clean';
}

function login(exec: Exec, settings: Op<string | undefined, StateError>): Op<LoginKind> {
  return op('claude-login')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, 'claude', ['auth', 'status', '--json']));
    const kind = output === undefined ? 'unknown' : claudeLoginKind(output.stdout);
    if (kind !== 'subscription') return kind;
    const read = await ctx.use(tried(settings));
    if (!read.ok) return 'unknown';
    const found = claudeSettingsKind(read.value);
    if (found === 'unreadable') return 'unknown';
    return found === 'key' ? 'api-key' : kind;
  });
}

export function claudeHarness(input: {
  readonly exec: Exec;
  readonly models: readonly string[];
  readonly settings?: Op<string | undefined, StateError>;
}): HarnessPort {
  return portOf({
    kind: 'claude',
    exec: input.exec,
    docs: CLAUDE_DOCS,
    keyVariables: CLAUDE_KEY_VARIABLES,
    clearCommand: '/clear',
    exitKeys: EXIT_TWICE,
    loginKind: () => login(input.exec, input.settings ?? valueOp<string | undefined>(undefined)),
    models: () => op('claude-models')(async () => Promise.resolve(input.models)),
    startArgs: (model, slot) => [
      '--model',
      model,
      '--permission-mode',
      'bypassPermissions',
      '-n',
      slot,
    ],
    startEnv: noEnv,
    verifiedWithHerdr: true,
    modelProof: ANY_LINE,
  });
}
