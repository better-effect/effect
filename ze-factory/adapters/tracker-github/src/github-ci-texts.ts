import { op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { CiTextsPort } from '@better-effect/zf-ports';
import { logLineOf } from './failed-log.ts';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';

export function githubCiTexts(context: GhContext): CiTextsPort {
  const { read } = ghTools(context);
  return {
    jobText: (jobID) =>
      op<{ errors: TrackerError }>('ci-job-text')(async (ctx) => {
        const args = ['run', 'view', '--job', String(jobID), '-R', context.repository, '--log'];
        const text = await ctx.use(read(args));
        return text.split('\n').map(logLineOf).join('\n');
      }),
  };
}
