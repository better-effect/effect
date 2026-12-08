import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
import type { HarnessName } from '../polish.ts';

const PolishGitErrorBase: NamedErrorConstructor<'PolishGitError'> = Object.freeze(
  NamedError('PolishGitError'),
);

export class PolishGitError extends PolishGitErrorBase<{
  readonly message: string;
}> {}

const PolishLaunchErrorBase: NamedErrorConstructor<'PolishLaunchError'> = Object.freeze(
  NamedError('PolishLaunchError'),
);

export class PolishLaunchError extends PolishLaunchErrorBase<{
  readonly program: string;
  readonly status: number;
  readonly message: string;
}> {}

const PolishHarnessVersionErrorBase: NamedErrorConstructor<'PolishHarnessVersionError'> =
  Object.freeze(NamedError('PolishHarnessVersionError'));

export class PolishHarnessVersionError extends PolishHarnessVersionErrorBase<{
  readonly harness: HarnessName;
  readonly message: string;
}> {}
