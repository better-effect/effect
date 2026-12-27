import { notImplemented } from '@better-effect/kernel';
import type { EffectOf } from './effect-types.ts';

export const labelsToCheck: (e: EffectOf<'file-issue'>) => readonly string[] = notImplemented;

export const eventIssueProblem: (e: EffectOf<'file-issue'>) => string | undefined = notImplemented;

export const labelsOfNewIssue: (e: EffectOf<'file-issue'>) => readonly string[] = notImplemented;
