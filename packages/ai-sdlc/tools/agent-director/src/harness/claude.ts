import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, propertyOf, isBoolean, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { LoginKind } from '../model.ts';
import type { Exec, HarnessPort } from '../ports.ts';
import { EXIT_TWICE, noEnv, outputOf, portOf } from './shared.ts';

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

function login(exec: Exec): Op<LoginKind> {
  return op('claude-login')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, 'claude', ['auth', 'status', '--json']));
    return output === undefined ? 'unknown' : claudeLoginKind(output.stdout);
  });
}

export function claudeHarness(input: {
  readonly exec: Exec;
  readonly models: readonly string[];
}): HarnessPort {
  return portOf({
    kind: 'claude',
    exec: input.exec,
    docs: CLAUDE_DOCS,
    keyVariables: CLAUDE_KEY_VARIABLES,
    clearCommand: '/clear',
    exitKeys: EXIT_TWICE,
    loginKind: () => login(input.exec),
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
  });
}
