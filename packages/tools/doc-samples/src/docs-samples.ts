import { notImplemented } from '@better-effect/kernel';
import type { SampleCheckSettings } from './settings.ts';

export type SampleRule = 'copied-result-switch' | 'placeholder-op-name' | 'wildcard-module-syntax';

export interface SampleFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: SampleRule;
}

export interface SampleReport {
  readonly checked: readonly string[];
  readonly findings: readonly SampleFinding[];
}

export const PLACEHOLDER_OP_NAME = 'name';

export const RULE_MESSAGES: Readonly<Record<SampleRule, string>> = Object.freeze({
  'copied-result-switch':
    'a switch over all four result kinds is a copy: use use() in an op, unwrap() in a script or a test, or one edge helper such as toResponse',
  'placeholder-op-name': `"${PLACEHOLDER_OP_NAME}" is a placeholder: give the op a descriptive name, such as 'loadUser'`,
  'wildcard-module-syntax':
    "a wildcard import or export hides what the sample takes (DL-264): name each import and export, for example import { z } from 'zod/mini'",
});

export const checkDocSamples: (root: string, settings: SampleCheckSettings) => SampleReport =
  notImplemented;
