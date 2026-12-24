import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { LoginKind } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  EXIT_ONCE,
  outputOf,
  plainText,
  pluginOf,
  rootWordsOf,
} from '@better-effect/zf-harness-contract';
import { opencodeTarget, opencodeTelemetry } from './otel/index.ts';
import { OPENCODE_BINARY } from './binary.ts';

export const OPENCODE_DOCS = 'https://opencode.ai/docs';
export const OPENCODE_KEY_VARIABLES: readonly string[] = Object.freeze([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'OPENAI_BASE_URL',
  'XAI_API_KEY',
  'GROK_API_KEY',
  'OPENROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
  'ZAI_API_KEY',
  'ZHIPU_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
]);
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
      outputOf(exec, OPENCODE_BINARY, ['auth', 'list', '--format', 'json']),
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
    const output = await ctx.use(outputOf(exec, OPENCODE_BINARY, ['models']));
    return output === undefined ? [] : opencodeModels(output.stdout, providers);
  });
}

export function stripVendor(model: string): string {
  const slash = model.indexOf('/');
  return slash === -1 ? model : model.slice(slash + 1);
}

export const opencodeHarness: HarnessFactory = (host) =>
  pluginOf({
    id: 'opencode',
    binary: OPENCODE_BINARY,
    displayName: 'OpenCode',
    exec: host.exec,
    docs: OPENCODE_DOCS,
    loginFix: 'opencode auth login',
    keyVariables: OPENCODE_KEY_VARIABLES,
    loginKind: () => login(host.exec),
    modelList: () => models(host.exec),
    normalize: stripVendor,
    startArgs: ({ place }) => ['--auto', '--standalone', ...rootWordsOf(place)],
    startEnv: (model, textReply) => ({
      OPENCODE_CONFIG_CONTENT: JSON.stringify(
        textReply === true
          ? {
              model,
              permissions: ['shell', 'subagent', 'webfetch', 'websearch'].map((action) => ({
                action,
                resource: '*',
                effect: 'deny',
              })),
            }
          : { model },
      ),
    }),
    exitKeys: EXIT_ONCE,
    sandbox: 'none',
    telemetry: opencodeTarget,
    usage: opencodeTelemetry,
  });
