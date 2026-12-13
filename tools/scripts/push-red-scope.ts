import { notImplemented } from '@better-effect/kernel';
import type { Environment, PushedRef } from './push-checks.ts';

export const isRedSubject: (subject: string) => boolean = notImplemented;

export const redCommitOfPush: (
  root: string,
  env: Environment,
  ref: PushedRef,
) => Promise<string | undefined> = notImplemented;

export const redScopeEnvironment: (
  root: string,
  env: Environment,
  issue: number,
  ghToken: (() => Promise<string | undefined>) | undefined,
) => Promise<Environment> = notImplemented;

export const repositoryOf: (url: string) => string | undefined = notImplemented;
