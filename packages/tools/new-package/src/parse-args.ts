import { NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { PackageOptions } from './package-options.ts';

export class UsageError extends NamedError('UsageError')<{ readonly message: string }> {}

export type ParsedArgs = PackageOptions & { readonly dryRun: boolean };

export const parseArgs: (args: readonly string[]) => Result<ParsedArgs, UsageError> =
  notImplemented;
