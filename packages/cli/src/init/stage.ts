import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import { AKAMAI_FILE, FASTLY_FILE, MONOREPO_FILES } from './detect.ts';
import type { Detection } from './detect.ts';

export const SNAPSHOT_FILES: readonly string[] = Object.freeze([
  ...MONOREPO_FILES,
  FASTLY_FILE,
  AKAMAI_FILE,
  'package.json',
]);

export interface InitResult {
  readonly detections: readonly Detection[];
  readonly lines: readonly string[];
}

export const runInit = (cwd: string, ports: Ports): Op<InitResult> => {
  return notImplemented();
};
