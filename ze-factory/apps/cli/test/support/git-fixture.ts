import { execFileSync } from 'node:child_process';
import type { Environment } from '@better-effect/zf-model';

const NO_USER_CONFIG = Object.freeze({
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
});
const IDENTITY = Object.freeze({
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});

export function gitEnvironmentOf(inherited: Environment): Environment {
  const kept = Object.entries(inherited).filter(([name]) => !name.startsWith('GIT_'));
  return Object.freeze({ ...Object.fromEntries(kept), ...NO_USER_CONFIG });
}

export const GIT_ENVIRONMENT: Environment = Object.freeze({
  ...gitEnvironmentOf(process.env),
  ...IDENTITY,
});

export function gitOutput(environment: Environment, cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function sh(cwd: string, ...args: string[]): string {
  return gitOutput(GIT_ENVIRONMENT, cwd, ...args).trim();
}
