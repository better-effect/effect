import { notImplemented } from '@better-effect/kernel';

export const PURE_NODE_MODULES: readonly string[] = Object.freeze(['node:path']);

export const isPureNodeCall: (rootName: string, source: string) => boolean = notImplemented;
