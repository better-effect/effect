import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobPassPorts, JobFault } from '@better-effect/zf-job-contract';
import { freshPullStands } from './link.ts';
import type { PullFacts } from './pull-facts.ts';
import { WRITTEN_BY } from './return-item.ts';

const RULE = `Put \`Closes #<n>\` with an open issue alone on the first line of the body, or close the PR. Until then the runner gives this PR no work. ${WRITTEN_BY}`;

function firstLineFor({ link }: PullFacts): string | undefined {
  switch (link.kind) {
    case 'not-open':
      return `The issue of this PR is #${String(link.issue)}, and #${String(link.issue)} is closed.`;
    case 'other-form':
      return 'The runner cannot read the issue of this PR: its closing line has another form.';
    case 'no-issue':
      return 'This PR has no open issue: its body has no closing line.';
    case 'linked':
      return undefined;
    default:
      return link satisfies never;
  }
}

export function sayLost(
  ports: JobPassPorts,
  facts: PullFacts,
): Op<'said' | 'stands' | 'changed', JobFault> {
  return op<{ errors: JobFault }>('pr-care-lost')(
    async (ctx): Promise<'said' | 'stands' | 'changed'> => {
      const firstLine = firstLineFor(facts);
      if (firstLine === undefined) return 'changed';
      const pull = await ctx.use(ports.tracker.pullLabels(facts.number));
      if (pull.state !== 'open' || pull.body !== facts.input.pull.body) return 'changed';
      if (facts.link.kind === 'not-open') {
        const issue = await ctx.use(ports.tracker.issue(facts.link.issue));
        if (issue.state !== 'closed') return 'changed';
      }
      if (!(await ctx.use(freshPullStands(ports, facts)))) return 'changed';
      return await ctx.use(sayOnce(ports, { item: facts.number, firstLine, lines: [RULE] }));
    },
  );
}
