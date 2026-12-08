import type { CheckFinding } from '../types.ts';

export interface AgentBatch {
  readonly shown: readonly CheckFinding[];
  readonly total: number;
  readonly left: number;
  readonly summary: string;
}

function byPlace(a: CheckFinding, b: CheckFinding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  const line = (a.line ?? 0) - (b.line ?? 0);
  if (line !== 0) return line;
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  if (a.message === b.message) return 0;
  return a.message < b.message ? -1 : 1;
}

export function sortFindings(findings: readonly CheckFinding[]): readonly CheckFinding[] {
  return [...findings].toSorted(byPlace);
}

export function agentBatch(findings: readonly CheckFinding[], size: number): AgentBatch {
  const shown = [...findings].toSorted(byPlace).slice(0, size);
  const total = findings.length;
  const left = total - shown.length;
  return {
    shown,
    total,
    left,
    summary: `${String(shown.length)} of ${String(total)} findings shown, ${String(left)} left. Fix these, commit, run again.`,
  };
}
