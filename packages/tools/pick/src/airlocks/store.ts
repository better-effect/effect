import { notImplemented } from '@better-effect/kernel';
import type { Store } from '../cache.ts';

export const CACHE_FOLDER_NAME = 'pick-cache';

export const fileStore: (folder: string) => Store = notImplemented;

export const cacheFile: (folder: string, key: string) => string = notImplemented;

export const cacheFolder: () => string = notImplemented;
