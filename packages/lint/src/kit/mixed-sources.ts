import { notImplemented } from '@better-effect/kernel';
import type { YagniRule } from './create-rule.ts';

export const EVERY_EXPORT = '*';

export interface KnownSource {
  readonly module: string;
  readonly exports: readonly string[];
}

export interface MixedSourcesSpec {
  readonly name: string;
  readonly messageId: string;
  readonly description: string;
  readonly sources: readonly KnownSource[];
}

export const mixedSourcesRule: (spec: MixedSourcesSpec) => YagniRule = notImplemented;
