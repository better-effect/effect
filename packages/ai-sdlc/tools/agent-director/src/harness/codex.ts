import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { LoginKind } from '../model.ts';
import type { Exec, HarnessPort } from '../ports.ts';
import { ANY_LINE, EXIT_TWICE, noEnv, outputOf, plainText, portOf } from './shared.ts';

export const CODEX_DOCS = 'https://developers.openai.com/codex/cli';
export const CODEX_KEY_VARIABLES: readonly string[] = Object.freeze([
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'OPENAI_BASE_URL',
]);
export const CODEX_EFFORT = 'model_reasoning_effort=high';
export const CODEX_NO_UPDATE_CHECK = 'check_for_update_on_startup=false';
export const CODEX_DISABLED_FEATURES: readonly string[] = Object.freeze([
  'apps',
  'plugins',
  'remote_plugin',
  'plugin_sharing',
  'browser_use',
  'browser_use_external',
  'browser_use_full_cdp_access',
  'computer_use',
  'in_app_browser',
]);

const CHATGPT_LOGIN = 'Logged in using ChatGPT';
const KEY_LOGIN: Readonly<RegExp> = Object.freeze(/API key/iu);
const NOT_LOGGED_IN: Readonly<RegExp> = Object.freeze(/Not logged in/iu);
const LISTED = 'list';

export function codexLoginKind(text: string): LoginKind {
  const plain = plainText(text);
  if (plain.includes(CHATGPT_LOGIN)) return 'subscription';
  if (KEY_LOGIN.test(plain)) return 'api-key';
  return NOT_LOGGED_IN.test(plain) ? 'none' : 'unknown';
}

export function codexModels(stdout: string): readonly string[] | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const entries = parsed.value['models'];
  if (!isArray(entries)) return undefined;
  return entries.flatMap((item) => {
    const slug = propertyOf(item, 'slug', isString);
    return slug !== undefined && propertyOf(item, 'visibility', isString) === LISTED ? [slug] : [];
  });
}

function login(exec: Exec): Op<LoginKind> {
  return op('codex-login')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, 'codex', ['login', 'status']));
    return output === undefined ? 'unknown' : codexLoginKind(`${output.stdout}\n${output.stderr}`);
  });
}

function models(exec: Exec): Op<readonly string[]> {
  return op('codex-models')(async (ctx) => {
    const first = await ctx.use(outputOf(exec, 'codex', ['debug', 'models']));
    const listed = first === undefined ? undefined : codexModels(first.stdout);
    if (listed !== undefined) return listed;
    const bundled = await ctx.use(outputOf(exec, 'codex', ['debug', 'models', '--bundled']));
    return (bundled === undefined ? undefined : codexModels(bundled.stdout)) ?? [];
  });
}

export function codexHarness(input: { readonly exec: Exec }): HarnessPort {
  return portOf({
    kind: 'codex',
    exec: input.exec,
    docs: CODEX_DOCS,
    keyVariables: CODEX_KEY_VARIABLES,
    clearCommand: '/new',
    exitKeys: EXIT_TWICE,
    loginKind: () => login(input.exec),
    models: () => models(input.exec),
    startArgs: (model) => [
      '-m',
      model,
      '-c',
      CODEX_EFFORT,
      '-c',
      CODEX_NO_UPDATE_CHECK,
      ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
      '--dangerously-bypass-approvals-and-sandbox',
    ],
    startEnv: noEnv,
    verifiedWithHerdr: true,
    herdrIntegration: false,
    modelProof: ANY_LINE,
  });
}
