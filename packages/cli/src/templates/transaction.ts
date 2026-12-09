// eslint-disable-next-line import/no-extraneous-dependencies, node/no-unpublished-import -- The RED stub uses a dev-only kernel helper that GREEN removes (#420).
import { notImplemented } from '@better-effect/kernel';
import type { Template } from '../generate.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

export const transactionTemplate: (library: TransactionLibrary) => Template = notImplemented;
