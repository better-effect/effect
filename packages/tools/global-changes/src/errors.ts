import { NamedError } from '@better-effect/kernel';

export class GlobalProbeError extends NamedError('GlobalProbeError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(options === undefined ? { message } : { message, cause: options.cause });
  }
}
