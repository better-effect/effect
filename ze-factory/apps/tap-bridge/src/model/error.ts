import { NamedError } from '@better-effect/kernel';

export class BridgeError extends NamedError('BridgeError')<{ readonly message: string }> {}
