import path from 'node:path';
import { harnessHomeOf } from '@better-effect/zf-harness-contract/otel';
import type { Env } from '@better-effect/zf-harness-contract/otel';

export const GROK_HOME_VARIABLE = 'GROK_HOME';
export const GROK_AUTH_VARIABLE = 'GROK_AUTH_PATH';
export const GROK_FOLDER = '.grok';

export function grokHomeOf(env: Env, userHome: string): string {
  return harnessHomeOf({ named: env[GROK_HOME_VARIABLE], userHome, folder: GROK_FOLDER });
}

export function grokAuthFileOf(env: Env, userHome: string): string {
  const named = (env[GROK_AUTH_VARIABLE] ?? '').trim();
  return named === '' ? path.join(grokHomeOf(env, userHome), 'auth.json') : named;
}
