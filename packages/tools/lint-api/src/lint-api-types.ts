import type ts from 'typescript';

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

export interface ApiRepository {
  readonly root: string;
  readonly packages: string;
}

export interface PublicApi extends ApiRepository {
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
