import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_ALLOW_FILE, DEFAULT_UPSTREAM } from './options.ts';

export { DEFAULT_ALLOW_FILE, DEFAULT_UPSTREAM };

export const DEFAULT_ROOTS: readonly string[] = Object.freeze(['packages', 'tools']);

export const SKIPPED_PATHS: readonly string[] = Object.freeze<string[]>([]);

export const SKIPPED_DIRECTORIES: readonly string[] = Object.freeze([
  'node_modules',
  'dist',
  'out-tsc',
  '.nx',
  'coverage',
  'artifacts',
  '.git',
]);

export const CLEAN_ROOM_FORMATS: readonly string[] = Object.freeze([
  'typescript',
  'tsx',
  'javascript',
]);

export const JSCPD_CONFIG = 'packages/tools/clean-room/clean-room-jscpd.json';

export const TEMP_PREFIX = 'clean-room-jscpd-';

export const main: (args: readonly string[], cwd: string) => Op<number> = notImplemented;
