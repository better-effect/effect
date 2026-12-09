import { notImplemented } from '@better-effect/kernel';
import type ts from 'typescript';
import type { ApiRule } from '../../../../tools/scripts/lint-api-model.ts';
import type { readExceptions as CurrentReadExceptions } from '../../../../tools/scripts/lint-api-casing-allow.ts';
import type { publicNames as CurrentPublicNames } from '../../../../tools/scripts/lint-api-casing-names.ts';
import type { publicSignatureSites as CurrentPublicSignatureSites } from '../../../../tools/scripts/lint-api-signals.ts';
import type { isTypeOnly as CurrentIsTypeOnly } from '../../../../tools/scripts/lint-api-symbols.ts';
import type {
  checkRepository as CurrentCheckRepository,
  createReusableSources as CurrentCreateReusableSources,
  formatFinding as CurrentFormatFinding,
  publicEntries as CurrentPublicEntries,
  readPublicApi as CurrentReadPublicApi,
} from '../../../../tools/scripts/lint-api.ts';
import type { booleanProperties as CurrentBooleanProperties } from '../../../../tools/scripts/lint-api/boolean-is-prefix.ts';
import type { outputRoots as CurrentOutputRoots } from '../../../../tools/scripts/lint-api/bytes-are-uint8array.ts';
import type { checkCasing as CurrentCheckCasing } from '../../../../tools/scripts/lint-api/casing.ts';
import type { mirroredDeclarations as CurrentMirroredDeclarations } from '../../../../tools/scripts/lint-api/mirrors-tag.ts';
import type { optionMembers as CurrentOptionMembers } from '../../../../tools/scripts/lint-api/no-negative-option.ts';
import type { publicCallables as CurrentPublicCallables } from '../../../../tools/scripts/lint-api/sync-twin-naming.ts';

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral;
export function isStringLiteral(): never {
  return notImplemented();
}
export const CASING_ALLOW_FILE: string = '';
export const readExceptions: typeof CurrentReadExceptions = notImplemented;
export const publicNames: typeof CurrentPublicNames = notImplemented;
export const API_RULES: readonly ApiRule[] = Object.freeze([]);
export const SOURCE_CONDITION: string = '';
export const publicSignatureSites: typeof CurrentPublicSignatureSites = notImplemented;
export const isTypeOnly: typeof CurrentIsTypeOnly = notImplemented;
export const checkRepository: typeof CurrentCheckRepository = notImplemented;
export const createReusableSources: typeof CurrentCreateReusableSources = notImplemented;
export const formatFinding: typeof CurrentFormatFinding = notImplemented;
export const publicEntries: typeof CurrentPublicEntries = notImplemented;
export const readPublicApi: typeof CurrentReadPublicApi = notImplemented;
export const booleanIsPrefix: ApiRule = Object.freeze({
  id: 'boolean-is-prefix',
  check: notImplemented,
});
export const booleanProperties: typeof CurrentBooleanProperties = notImplemented;
export const bytesAreUint8Array: ApiRule = Object.freeze({
  id: 'bytes-are-uint8array',
  check: notImplemented,
});
export const outputRoots: typeof CurrentOutputRoots = notImplemented;
export const callbackSignalLast: ApiRule = Object.freeze({
  id: 'callback-signal-last',
  check: notImplemented,
});
export const casing: ApiRule = Object.freeze({ id: 'casing', check: notImplemented });
export const checkCasing: typeof CurrentCheckCasing = notImplemented;
export const factoryNaming: ApiRule = Object.freeze({
  id: 'factory-naming',
  check: notImplemented,
});
export const mirroredDeclarations: typeof CurrentMirroredDeclarations = notImplemented;
export const mirrorsTag: ApiRule = Object.freeze({ id: 'mirrors-tag', check: notImplemented });
export const noNegativeOption: ApiRule = Object.freeze({
  id: 'no-negative-option',
  check: notImplemented,
});
export const optionMembers: typeof CurrentOptionMembers = notImplemented;
export const signalInOptions: ApiRule = Object.freeze({
  id: 'signal-in-options',
  check: notImplemented,
});
export const publicCallables: typeof CurrentPublicCallables = notImplemented;
export const syncTwinNaming: ApiRule = Object.freeze({
  id: 'sync-twin-naming',
  check: notImplemented,
});

export type { CasingException } from '../../../../tools/scripts/lint-api-casing-allow.ts';
export type {
  ApiCheckReport,
  ApiEntry,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicParameter,
  PublicSignature,
} from '../../../../tools/scripts/lint-api-model.ts';
export type { SignatureSite } from '../../../../tools/scripts/lint-api-signals-sites.ts';
export type { ReusableSources } from '../../../../tools/scripts/lint-api.ts';
export type { MirroredDeclaration } from '../../../../tools/scripts/lint-api/mirrors-tag.ts';
