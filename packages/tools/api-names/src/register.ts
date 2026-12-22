import { notImplemented } from '@better-effect/kernel';
import type { ChangeFinding, MappingEntry, NameChange, Register, ReportExports } from './model.ts';

export interface RegisterInput {
  readonly reports: readonly ReportExports[];
  readonly changes: readonly NameChange[];
  readonly mapping: readonly MappingEntry[];
}

export interface ChangesInput {
  readonly reports: readonly ReportExports[];
  readonly changes: readonly NameChange[];
}

export interface MissingInput {
  readonly base: readonly ReportExports[];
  readonly head: readonly ReportExports[];
  readonly changes: readonly NameChange[];
}

export function buildRegister(input: RegisterInput): Register;
export function buildRegister(): Register {
  return notImplemented();
}

export function checkChanges(input: ChangesInput): readonly ChangeFinding[];
export function checkChanges(): readonly ChangeFinding[] {
  return notImplemented();
}

export function missingChanges(input: MissingInput): readonly ChangeFinding[];
export function missingChanges(): readonly ChangeFinding[] {
  return notImplemented();
}
