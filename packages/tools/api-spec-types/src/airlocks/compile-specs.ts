import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CreateProgramOptions, Program } from 'typescript';
import type { ApiSpecTypesError } from '../errors.ts';
import type { CompilerSetup } from '../setups.ts';

export type CreateProgram = (options: CreateProgramOptions) => Program;

export interface CompileRequest {
  readonly folder: string;
  readonly files: readonly string[];
  readonly setup: CompilerSetup;
  readonly createProgram: CreateProgram;
}

export interface SpecDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly code: number;
  readonly message: string;
}

export const compileSpecs: (
  request: CompileRequest,
) => Op<readonly SpecDiagnostic[], ApiSpecTypesError> = notImplemented;
