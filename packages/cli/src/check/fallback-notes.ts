import type { CheckFinding } from '../types.ts';
import type { ReportFacts } from './migration-report.ts';

export function fallbackNotes(facts: ReportFacts | undefined): readonly CheckFinding[] {
  return (facts?.fallbacks ?? []).map(({ file, line, why }) => ({
    rule: 'CK-07',
    file,
    line,
    message: `The last upgrade used a fallback here${why}. Review the site and rewrite it by hand if the behaviour differs.`,
  }));
}
