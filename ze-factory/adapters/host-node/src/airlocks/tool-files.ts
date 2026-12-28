import { readFileSync, statSync } from 'node:fs';
import { settleSync } from '@better-effect/kernel';
import type { ToolFiles } from '../tool-starts.ts';

export const TOOL_FILES: ToolFiles = Object.freeze({
  read: (file: string) => {
    const read = settleSync(() => readFileSync(file, 'utf8'));
    return read.kind === 'ok' ? read.value : undefined;
  },
  changedAt: (file: string) => {
    const seen = settleSync(() => statSync(file).mtimeMs);
    return seen.kind === 'ok' ? seen.value : undefined;
  },
});
