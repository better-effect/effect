import { notImplemented } from '@better-effect/kernel';

export const ATTRIBUTES_FILE = '.gitattributes';

export const plansAttributes: (issueText: string) => boolean = notImplemented;

export const attributesRulesOf: (planned: boolean) => readonly string[] = notImplemented;
