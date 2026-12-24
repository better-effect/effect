import { onlyWorkspaceLinksMoved } from './lockfile-scope.ts';
import type { NarrowBy, PreflightGroup } from './preflight-model.ts';

export interface ScopeSource {
  readonly mergeBase: (base: string) => string | undefined;
  readonly changedSince: (revision: string) => readonly string[] | undefined;
  readonly lockAt: (revision: string, file: string) => string | undefined;
  readonly lockNow: (file: string) => string | undefined;
}

export interface Scoped {
  readonly args: readonly string[];
  readonly note: string | undefined;
}

const FILES_SEPARATOR = ',';
const FILES_WORD = '--files=';
export const FILES_ARG_BYTES = 64 * 1024;
const UNLISTABLE_NAME: Readonly<RegExp> = Object.freeze(/[,\r\n]/u);

function wide(args: readonly string[], note?: string): Scoped {
  return { args, note };
}

function lockProblem(rule: NarrowBy, source: ScopeSource, mergeBase: string): string | undefined {
  const before = source.lockAt(mergeBase, rule.lockfile);
  const now = source.lockNow(rule.lockfile);
  if (before === undefined || now === undefined) return `${rule.lockfile} cannot be read`;
  return onlyWorkspaceLinksMoved(before, now)
    ? undefined
    : `${rule.lockfile} moved a version of an external package`;
}

function narrowed(
  group: PreflightGroup,
  rule: NarrowBy,
  position: number,
  files: readonly string[],
): Scoped {
  const rest = files.filter((file) => file !== rule.lockfile);
  if (rest.length === 0 || rest.some((file) => UNLISTABLE_NAME.test(file))) {
    return wide(group.args, 'affected scope stays wide: the changed files cannot be listed');
  }
  const listed = `${FILES_WORD}${rest.join(FILES_SEPARATOR)}`;
  const bytes = Buffer.byteLength(listed);
  if (bytes > FILES_ARG_BYTES) {
    return wide(
      group.args,
      `affected scope stays wide: the --files argument would hold ${String(bytes)} bytes, more than ${String(FILES_ARG_BYTES)}`,
    );
  }
  const args = group.args.map((arg, index) => (index === position ? listed : arg));
  const note = `affected scope is narrow: ${rule.lockfile} moved only workspace links, ${String(rest.length)} files are named in place of --base=${rule.base}`;
  return { args, note };
}

export function scopedArgs(group: PreflightGroup, source: ScopeSource): Scoped {
  const rule = group.narrowBy;
  const position = rule === undefined ? -1 : group.args.indexOf(`--base=${rule.base}`);
  if (rule === undefined || position < 0) return wide(group.args);
  const mergeBase = source.mergeBase(rule.base);
  const files = mergeBase === undefined ? undefined : source.changedSince(mergeBase);
  if (mergeBase === undefined || files === undefined) return wide(group.args);
  if (!files.includes(rule.lockfile)) return wide(group.args);
  const problem = lockProblem(rule, source, mergeBase);
  return problem === undefined
    ? narrowed(group, rule, position, files)
    : wide(group.args, `affected scope stays wide: ${problem}`);
}
