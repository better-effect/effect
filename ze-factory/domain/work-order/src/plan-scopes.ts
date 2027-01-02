import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { labelCatalog, scopeProblems } from '@better-effect/zf-process-rules';
import { MEASURE_BASE, planHeadingsOf } from './measure-kit.ts';
import type { ScratchContext } from './scratch-request.ts';

export function scopeRows(
  context: ScratchContext,
  labels: readonly string[],
  body: string,
): Op<readonly string[]> {
  return op('measure-plan-scopes')(async (ctx) => {
    const file = context.labelsFile;
    if (file === undefined) return [];
    const paths = planHeadingsOf(body).map((entry) => entry.path);
    if (paths.length === 0) return [];
    const read = await ctx.use(settle(context.git.showFile(MEASURE_BASE, file)));
    const catalog = labelCatalog(read.kind === 'ok' ? (read.value ?? '') : '');
    if (catalog.length === 0)
      return [
        '- Scope check unavailable. Read the label catalog before verifying the planned files.',
      ];
    const problems = scopeProblems(catalog, labels, paths);
    if (problems.length === 0) return ['- Scope labels match the planned files.'];
    return [
      '',
      '## Scope labels for the planned files',
      '',
      ...problems.map((problem) => `- ${problem}`),
    ];
  });
}
