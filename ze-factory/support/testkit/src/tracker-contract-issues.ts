import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { failureOfOp, same, valueOfOp } from './tracker-contract-types.ts';
import type { ContractCase } from './tracker-contract-types.ts';

export function issueContract(): readonly ContractCase<IssueTrackerPort>[] {
  return [
    {
      id: 'ADTK-11',
      title: 'login answers a name that is not empty',
      kind: 'valid',
      run: async ({ port }) => same((await valueOfOp(port.login())).length > 0, true),
    },
    {
      id: 'ADTK-12',
      title: 'a posted comment is listed with the id and the body that postComment answered',
      kind: 'valid',
      run: async ({ port, known }) => {
        const posted = await valueOfOp(port.postComment(known.issue, 'contract body'));
        const listed = await valueOfOp(port.comments(known.issue));
        const found = listed.find((comment) => comment.id === posted.id);
        return same(found?.body ?? null, 'contract body');
      },
    },
    {
      id: 'ADTK-13',
      title: 'addLabel puts the label on the issue and removeLabel takes it off again',
      kind: 'valid',
      run: async ({ port, known }) => {
        await valueOfOp(port.addLabel(known.issue, 'contract:label'));
        const added = (await valueOfOp(port.issue(known.issue))).labels.includes('contract:label');
        await valueOfOp(port.removeLabel(known.issue, 'contract:label'));
        const removed = (await valueOfOp(port.issue(known.issue))).labels.includes(
          'contract:label',
        );
        return same([added, removed], [true, false]);
      },
    },
    {
      id: 'ADTK-14',
      title: 'a filed issue can be read back with its title',
      kind: 'valid',
      run: async ({ port }) => {
        const made = await valueOfOp(
          port.fileIssue({ title: 'contract issue', body: 'text', labels: ['kind:contract'] }),
        );
        return same((await valueOfOp(port.issue(made.number))).title, 'contract issue');
      },
    },
    {
      id: 'ADTK-15',
      title: 'reading an issue that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.issue(known.missing)), 'tracker-error'),
    },
    {
      id: 'ADTK-16',
      title: 'editing a comment that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.editComment(known.missing, 'text')), 'tracker-error'),
    },
    {
      id: 'ADTK-17',
      title: 'a read that breaks fails with a TrackerError and the next read works again',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('issue');
        const first = await failureOfOp(port.issue(known.issue));
        const second = (await valueOfOp(port.issue(known.issue))).number;
        return same([first, second], ['tracker-error', known.issue]);
      },
    },
    {
      id: 'ADTK-18',
      title: 'a write that breaks fails with a TrackerError',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('postComment');
        return same(await failureOfOp(port.postComment(known.issue, 'lost')), 'tracker-error');
      },
    },
    {
      id: 'ADTK-19',
      title: 'a read that answers garbage fails with a TrackerError and the next read works again',
      kind: 'exceptional',
      run: async ({ port, known, malformNext }) => {
        malformNext('issue');
        const first = await failureOfOp(port.issue(known.issue));
        const second = (await valueOfOp(port.issue(known.issue))).number;
        return same([first, second], ['tracker-error', known.issue]);
      },
    },
  ];
}
