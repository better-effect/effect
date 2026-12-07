import { notImplemented } from '@better-effect/kernel';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-model.ts';

export interface PublicProperty extends Pick<ApiFinding, 'packageName' | 'subpath' | 'exportName'> {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

export const booleanProperties: (api: PublicApi) => readonly PublicProperty[] = notImplemented;

export const booleanIsPrefix: ApiRule = Object.freeze({ id: '', check: notImplemented });
