import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { LoginKind } from '../model.ts';
import type { Exec, ExecOutput, HarnessPort } from '../ports.ts';
import { CLAUDE_KEY_VARIABLES } from './claude.ts';
import { CODEX_KEY_VARIABLES } from './codex.ts';
import { GROK_KEY_VARIABLES } from './grok.ts';
import { EXIT_ONCE, outputOf, plainText, portOf } from './shared.ts';

export const OPENCODE_DOCS = 'https://opencode.ai/docs';
export const OPENCODE_OWN_KEY_VARIABLES: readonly string[] = Object.freeze([
  'OPENROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
  'ZAI_API_KEY',
  'ZHIPU_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
]);
export const OPENCODE_KEY_VARIABLES: readonly string[] = Object.freeze(
  [
    ...CLAUDE_KEY_VARIABLES,
    ...CODEX_KEY_VARIABLES,
    ...GROK_KEY_VARIABLES,
    ...OPENCODE_OWN_KEY_VARIABLES,
  ].filter((name, at, names) => names.indexOf(name) === at),
);
export const OPENCODE_SHARED_LOGIN: Readonly<Record<string, string>> = Object.freeze({
  'opencode-go': 'opencode',
});

const MCP_PREFIX = 'mcp_';
const OAUTH = 'oauth';
const MODEL_LINE: Readonly<RegExp> = Object.freeze(/^([a-z0-9][\w.-]*)\/\S+$/u);

function kindOf(connections: unknown): LoginKind {
  if (!isArray(connections) || connections.length === 0) return 'none';
  return connections.every((connection) => propertyOf(connection, 'method', isString) === OAUTH)
    ? 'subscription'
    : 'api-key';
}

export function opencodeProviders(stdout: string): ReadonlyMap<string, LoginKind> | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isArray(parsed.value)) return undefined;
  const providers = new Map<string, LoginKind>();
  for (const item of parsed.value) {
    const id = propertyOf(item, 'id', isString);
    if (id !== undefined && !id.startsWith(MCP_PREFIX) && isRecord(item)) {
      providers.set(id, kindOf(item['connections']));
    }
  }
  return providers;
}

export function opencodeModels(
  stdout: string,
  providers: ReadonlyMap<string, LoginKind>,
): readonly string[] {
  return plainText(stdout)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      const provider = MODEL_LINE.exec(line)?.[1];
      if (provider === undefined) return false;
      return providers.get(OPENCODE_SHARED_LOGIN[provider] ?? provider) === 'subscription';
    });
}

function providersOf(exec: Exec): Op<ReadonlyMap<string, LoginKind> | undefined> {
  return op('opencode-providers')(async (ctx) => {
    const output: ExecOutput | undefined = await ctx.use(
      outputOf(exec, 'opencode', ['auth', 'list', '--format', 'json']),
    );
    return output === undefined ? undefined : opencodeProviders(output.stdout);
  });
}

function login(exec: Exec): Op<LoginKind> {
  return op('opencode-login')(async (ctx) => {
    const providers = await ctx.use(providersOf(exec));
    if (providers === undefined) return 'unknown';
    const kinds = [...providers.values()];
    if (kinds.includes('subscription')) return 'subscription';
    return kinds.includes('api-key') ? 'api-key' : 'none';
  });
}

function models(exec: Exec): Op<readonly string[]> {
  return op('opencode-models')(async (ctx) => {
    const providers = await ctx.use(providersOf(exec));
    if (providers === undefined) return [];
    const output = await ctx.use(outputOf(exec, 'opencode', ['models']));
    return output === undefined ? [] : opencodeModels(output.stdout, providers);
  });
}

export function opencodeHarness(input: { readonly exec: Exec }): HarnessPort {
  return portOf({
    kind: 'opencode',
    exec: input.exec,
    docs: OPENCODE_DOCS,
    keyVariables: OPENCODE_KEY_VARIABLES,
    clearCommand: '/new',
    exitKeys: EXIT_ONCE,
    loginKind: () => login(input.exec),
    models: () => models(input.exec),
    startArgs: () => ['--auto'],
    startEnv: (model) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ model }) }),
  });
}
