import { commitAllowOf } from '@better-effect/zf-model';
import type { CommitAllowEntry } from '@better-effect/zf-model';

function ruleOf({ path, addsOnly }: CommitAllowEntry): string {
  const head = `A person allows the agent-director to commit one more file for this issue: \`${path}\`. No other path under \`.github/\` is allowed.`;
  if (addsOnly === undefined) return head;
  const lines = addsOnly.map((line) => JSON.stringify(line)).join(' and ');
  return `${head} The change of that file must add exactly these lines, each one shown as a JSON string with its leading spaces: ${lines}. Add no other line, also no empty line, and remove or change none. The director commits that file one time, so put the lines at the place that the plan names. It refuses any other change of the file.`;
}

export function commitAllowRulesOf(
  entries: readonly CommitAllowEntry[] | undefined,
  issue: number,
  edits: boolean,
): readonly string[] {
  return edits ? commitAllowOf(entries, issue).map(ruleOf) : [];
}
