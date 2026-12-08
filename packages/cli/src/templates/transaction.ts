import type { Template } from '../generate.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

export const transactionTemplate = (library: TransactionLibrary): Template => {
  throw notImplemented(library);
};
