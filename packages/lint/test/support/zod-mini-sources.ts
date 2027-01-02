export const lines = (...rows: readonly string[]): string => rows.join('\n');
export const afterZ = (...rows: readonly string[]): string =>
  lines("import { z } from 'zod/mini';", ...rows);
