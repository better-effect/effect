import { notImplemented } from '@better-effect/kernel';
import type { ApiRule, PublicApi } from '../lint-api-model.ts';

export const BYTES_ARE_UINT8ARRAY_RULE = 'bytes-are-uint8array';

export const outputRoots: (api: PublicApi) => readonly string[] = notImplemented;

const check: ApiRule['check'] = notImplemented;

export const bytesAreUint8Array: ApiRule = { id: BYTES_ARE_UINT8ARRAY_RULE, check };
