import { CoreError } from '@better-effect/zf-model';

export function failure(message: string, code: string, unwritten = false): CoreError {
  return new CoreError({ message, code, ...(unwritten ? { unwritten } : {}) });
}
