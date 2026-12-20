import { CORE_LABELS, CORE_OWNER } from '@better-effect/zf-model/internal/constants.ts';
import { CORE_CODES } from '@better-effect/zf-model/internal/errors.ts';

export type ProgramLookup = (program: string) => string | undefined;

export const SHELL_NAMES: readonly string[] = Object.freeze([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'tcsh',
  'csh',
  'nu',
  'pwsh',
  'elvish',
]);

export function isNotFound(code: string): boolean {
  return code === CORE_CODES.notFound || code === CORE_CODES.finished;
}

export function isShellName(program: string): boolean {
  const name = program.replace(/^-/u, '').split('/').pop() ?? '';
  return SHELL_NAMES.includes(name);
}

export function ownedBy(labels: Readonly<Record<string, string>>): boolean {
  return labels[CORE_LABELS.owner] === CORE_OWNER;
}
