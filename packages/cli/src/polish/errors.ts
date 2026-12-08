import { NamedError } from '@better-effect/core';
import type { HarnessName } from '../polish.ts';

export class PolishGitError extends NamedError('PolishGitError')<{
  readonly message: string;
}> {}

export class PolishLaunchError extends NamedError('PolishLaunchError')<{
  readonly program: string;
  readonly status: number;
  readonly message: string;
}> {}

export class PolishHarnessVersionError extends NamedError('PolishHarnessVersionError')<{
  readonly harness: HarnessName;
  readonly message: string;
}> {}
