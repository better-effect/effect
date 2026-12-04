import type { Template } from '../generate.ts';

export type SqlModule = 'sql-failures' | 'pg' | 'mysql' | 'sqlite';

export function sqlTemplate(module: SqlModule): Template {
  throw new Error(`not implemented: ${module}`);
}
