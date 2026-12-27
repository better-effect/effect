import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { err, NamedError, panic, settleSync } from '@better-effect/core';
import type { Err } from '@better-effect/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { builtinImports } from '@better-effect/tools-io/typescript-source';
import type ts from 'typescript';
import type { ApiFinding, ApiRule, PublicApi } from './lint-api-types.ts';
import { relativeFile } from './lint-api-symbols.ts';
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

export const NO_NODE_BUILTINS_IN_ROOT_RULE = 'no-node-builtins-in-root';

export const NODE_BUILTIN_MESSAGE =
  'is a Node builtin that the root entry reaches: move the code that needs it to a subpath entry, so the root entry runs in every runtime (PC-047)';

const ROOT_SUBPATH = '.';

const LIBRARY_TAG = 'scope:lib';

function isLibrary(root: string, file: string): boolean {
  const packages = path.join(root, 'packages');
  const [folder = ''] = path.relative(packages, file).split(path.sep, 1);
  const project = path.join(packages, folder, 'project.json');
  if (!existsSync(project)) return false;
  const read = settleSync((): unknown => JSON.parse(readFileSync(project, 'utf8')));
  if (read.kind !== 'ok') return panic(read.defect);
  const tags = isRecord(read.value) ? read.value['tags'] : undefined;
  return isArray(tags) && tags.includes(LIBRARY_TAG);
}

function rootBuiltins(api: PublicApi): readonly ApiFinding[] {
  return api.entries
    .filter(({ subpath, file }) => subpath === ROOT_SUBPATH && isLibrary(api.root, file))
    .flatMap(({ packageName, subpath, file }) =>
      builtinImports(api.program, file).map((found) => ({
        rule: NO_NODE_BUILTINS_IN_ROOT_RULE,
        packageName,
        subpath,
        exportName: '',
        file: relativeFile(api.root, found.file),
        line: found.line,
        name: found.specifier,
        message: NODE_BUILTIN_MESSAGE,
      })),
    );
}

export const noNodeBuiltinsInRoot: ApiRule = {
  id: NO_NODE_BUILTINS_IN_ROOT_RULE,
  check: rootBuiltins,
};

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
  noNodeBuiltinsInRoot,
];

export class ApiCheckError extends NamedError('ApiCheckError')<{ readonly message: string }> {}

export const failed = (message: string): Err<ApiCheckError> => err(new ApiCheckError({ message }));

export type JSON = Readonly<Record<string, unknown>>;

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
