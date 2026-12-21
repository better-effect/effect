import { foldersOf, rootWordsOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';

export const CODEX_PROFILE = 'zf-work-order';
export const CODEX_PROFILE_SELECT = `default_permissions="${CODEX_PROFILE}"`;
const CODEX_APPROVAL = 'never';
const CODEX_NO_SANDBOX = '--dangerously-bypass-approvals-and-sandbox';
const BASE_PROFILE = 'extends=":workspace", network={enabled=true}';

export function codexWritableTable(folders: readonly string[]): string {
  const rules = folders.map((folder) => `${JSON.stringify(folder)}="write"`);
  return `{${rules.join(', ')}}`;
}

function profileOf(folders: readonly string[]): string {
  const filesystem = folders.length === 0 ? '' : `, filesystem=${codexWritableTable(folders)}`;
  return `permissions.${CODEX_PROFILE}={${BASE_PROFILE}${filesystem}}`;
}

export function codexSandboxWords(place: HarnessPlace): readonly string[] {
  if (!place.confine) return [...rootWordsOf(place, '-C'), CODEX_NO_SANDBOX];
  return [
    ...rootWordsOf(place, '-C'),
    '-c',
    CODEX_PROFILE_SELECT,
    '-c',
    profileOf(foldersOf(place)),
    '--ask-for-approval',
    CODEX_APPROVAL,
  ];
}
