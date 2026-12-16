import { notImplemented } from '@better-effect/kernel';
import type { ReportFiles } from '../model.ts';

export const reportFiles: ReportFiles = Object.freeze({
  mkdtemp: notImplemented,
  writeFile: notImplemented,
  rename: notImplemented,
  rm: notImplemented,
});

export const readField: (owner: string, object: object, name: string) => unknown = notImplemented;
