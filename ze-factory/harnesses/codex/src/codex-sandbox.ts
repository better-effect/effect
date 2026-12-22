import path from 'node:path';
import { foldersOf, isSafePath, readOnlyOf, rootWordsOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';

export const CODEX_PROFILE = 'zf-work-order';
export const CODEX_PROFILE_SELECT = `default_permissions="${CODEX_PROFILE}"`;
const CODEX_APPROVAL = 'never';
const CODEX_NO_SANDBOX = '--dangerously-bypass-approvals-and-sandbox';
const BASE_PROFILE = 'extends=":workspace", network={enabled=true}';

export function codexRulesTable(writes: readonly string[], reads: readonly string[]): string {
  const rules = [
    ...writes.map((folder) => `${JSON.stringify(folder)}="write"`),
    ...reads.map((folder) => `${JSON.stringify(folder)}="read"`),
  ];
  return `{${rules.join(', ')}}`;
}

function holds(folder: string, target: string): boolean {
  const relative = path.relative(folder, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function profileOf(place: HarnessPlace): string {
  const reads = readOnlyOf(place);
  const unsafeReads = reads.filter((each) => !isSafePath(each));
  const writes = foldersOf(place).filter(
    (folder) =>
      isSafePath(folder) &&
      !reads.includes(folder) &&
      !unsafeReads.some((unsafe) => holds(folder, unsafe)),
  );
  const safeReads = reads.filter(isSafePath);
  const filesystem =
    writes.length + safeReads.length === 0
      ? ''
      : `, filesystem=${codexRulesTable(writes, safeReads)}`;
  return `permissions.${CODEX_PROFILE}={${place.textReply === true ? 'extends=":workspace", network={enabled=false}' : BASE_PROFILE}${filesystem}}`;
}

export function codexSandboxWords(place: HarnessPlace): readonly string[] {
  if (!(place.textReply ?? false) && !place.confine)
    return [...rootWordsOf(place, '-C'), CODEX_NO_SANDBOX];
  return [
    ...rootWordsOf(place, '-C'),
    '-c',
    CODEX_PROFILE_SELECT,
    '-c',
    profileOf(place),
    '--ask-for-approval',
    CODEX_APPROVAL,
  ];
}
