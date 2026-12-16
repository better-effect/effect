import { dirname } from 'node:path';
import { cwd } from 'node:process';
import { gitCommonDirectory } from './airlocks/process-root.ts';

export function defaultProcessRoot(): string {
  const folder = cwd();
  const common = gitCommonDirectory(folder);
  return common.kind === 'ok' && common.value !== '' ? dirname(common.value) : folder;
}
