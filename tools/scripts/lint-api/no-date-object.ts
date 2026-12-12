import { notImplemented } from '@better-effect/kernel';
import type ts from 'typescript';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-model.ts';

export const NO_DATE_OBJECT_RULE = 'no-date-object';

export const DATE_TYPE_NAME = 'Date';

export const DATE_OBJECT_MESSAGE =
  'a timestamp in the public API is an epoch-millisecond number (DL-58 C3): use number, for example from Date.now(), and convert at the edge';

export const UNRESOLVED_TYPE_MESSAGE =
  'the check cannot read it; fix the import or the name so lint:api sees the type';

export interface TypePosition {
  readonly name: string;
  readonly label: string;
  readonly file: string;
  readonly line: number;
  readonly type: ts.Type;
  readonly written: ts.TypeNode | undefined;
}

export const publicTypePositions: (api: PublicApi) => readonly TypePosition[] = notImplemented;

export const datePaths: (api: PublicApi, type: ts.Type) => readonly (readonly string[])[] =
  notImplemented;

const check: (api: PublicApi) => readonly ApiFinding[] = notImplemented;

export const noDateObject: ApiRule = { id: NO_DATE_OBJECT_RULE, check };
