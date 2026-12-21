import { createRequire } from 'node:module';
import path from 'node:path';
import { err, NamedError } from '@better-effect/core';
import type { Err } from '@better-effect/core';
import type ts from 'typescript';
import { noBareUnknown } from './lint-api-no-bare-unknown.ts';
import { noEnum } from './lint-api-no-enum.ts';
import { booleanIsPrefix } from './lint-api/boolean-is-prefix.ts';
import { bytesAreUint8Array } from './lint-api/bytes-are-uint8array.ts';
import { callbackSignalLast } from './lint-api/callback-signal-last.ts';
import { casing } from './lint-api/casing.ts';
import { factoryNaming } from './lint-api/factory-naming.ts';
import { mirrorsTag } from './lint-api/mirrors-tag.ts';
import { noDateObject } from './lint-api/no-date-object.ts';
import { noDuplicateConcept } from './lint-api/no-duplicate-concept.ts';
import { noNegativeOption } from './lint-api/no-negative-option.ts';
import { signalInOptions } from './lint-api/signal-in-options.ts';
import { syncTwinNaming } from './lint-api/sync-twin-naming.ts';
export { isRecord } from '@better-effect/kernel/guards';

export const SOURCE_CONDITION = '@better-effect/source';

export const METADATA_EXPORT = /\.json$/;

export const RULE_PREFIX = 'lint:api/';

export const AMBIENT_TYPES: readonly string[] = ['node'];

export const AMBIENT_TYPE_ROOT: string = path.dirname(
  path.dirname(createRequire(import.meta.url).resolve('@types/node/package.json')),
);

export interface ApiEntry {
  readonly packageName: string;
  readonly subpath: string;
  readonly file: string;
}

export interface PublicParameter {
  readonly name: string;
  readonly typeText: string;
  readonly optional: boolean;
  readonly rest: boolean;
}

export type SignatureKind = 'function' | 'method' | 'constructor';

export interface PublicSignature {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly name: string;
  readonly kind: SignatureKind;
  readonly file: string;
  readonly line: number;
  readonly parameters: readonly PublicParameter[];
  readonly returnTypeText: string;
  readonly guardedParameter: string | undefined;
  readonly returnsNonOkResultCause: boolean;
}

export interface PublicApi {
  readonly root: string;
  readonly program: ts.Program;
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
}

export interface ApiFinding {
  readonly rule: string;
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly message: string;
}

export interface ApiRule {
  readonly id: string;
  readonly check: (api: PublicApi) => readonly ApiFinding[];
}

export interface ApiCheckReport {
  readonly entries: readonly ApiEntry[];
  readonly signatures: readonly PublicSignature[];
  readonly findings: readonly ApiFinding[];
}

export const API_RULES: readonly ApiRule[] = [
  casing,
  mirrorsTag,
  signalInOptions,
  callbackSignalLast,
  syncTwinNaming,
  noDateObject,
  factoryNaming,
  bytesAreUint8Array,
  booleanIsPrefix,
  noNegativeOption,
  noBareUnknown,
  noEnum,
  noDuplicateConcept,
];

export class ApiCheckError extends NamedError('ApiCheckError')<{ readonly message: string }> {}

export const failed = (message: string): Err<ApiCheckError> => err(new ApiCheckError({ message }));

export type Json = Readonly<Record<string, unknown>>;

export interface Reader {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly packageName: string;
  readonly subpath: string;
}

export interface Label {
  readonly exportName: string;
  readonly name: string;
}
