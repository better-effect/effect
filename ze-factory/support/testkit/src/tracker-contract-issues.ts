import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { failureOfOp, same, valueOfOp } from './tracker-contract-types.ts';
import type { ContractCase, ContractRig } from './tracker-contract-types.ts';

function issueReadFault(
  id: string,
  title: string,
  arm: (rig: ContractRig<IssueTrackerPort>) => void,
): ContractCase<IssueTrackerPort> {
  return {
    id,
    title,
    kind: 'exceptional',
    run: async (rig) => {
      arm(rig);
      const first = await failureOfOp(rig.port.issue(rig.known.issue));
      const second = (await valueOfOp(rig.port.issue(rig.known.issue))).number;
      return same([first, second], ['tracker-error', rig.known.issue]);
    },
  };
}

export function issueContract(): readonly ContractCase<IssueTrackerPort>[] {
  return [
    {
      id: 'ADTK-5278-1',
      title: 'subIssues lists the children of an issue with none',
      kind: 'valid',
      run: async ({ port, known }) =>
        same((await valueOfOp(port.subIssues(known.issue))).length, 0),
    },
    {
      id: 'ADTK-5278-2',
      title: 'subIssues of an unknown issue fails',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.subIssues(known.missing)), 'tracker-error'),
    },
    {
      id: 'ADTK-11',
      title: 'login answers a name that is not empty',
      kind: 'valid',
      run: async ({ port }) => same((await valueOfOp(port.login())).length > 0, true),
    },
    {
      id: 'ADTK-27',
      title:
        'issuesCreatedBy lists the issue that the login filed after the time and not the issue it did not file',
      kind: 'valid',
      run: async ({ port, known }) => {
        const login = await valueOfOp(port.login());
        const filed = await valueOfOp(
          port.fileIssue({ title: 'contract created', body: 'text', labels: [] }),
        );
        const listed = await valueOfOp(port.issuesCreatedBy(login, '2020-01-01T00:00:00Z'));
        const other = await valueOfOp(port.issuesCreatedBy('nobody-else', '2020-01-01T00:00:00Z'));
        return same(
          [
            listed.map((issue) => issue.number).includes(filed.number),
            listed.map((issue) => issue.number).includes(known.issue),
            other.length,
          ],
          [true, false, 0],
        );
      },
    },
    {
      id: 'ADTK-5264-3',
      title: 'issuesWithLabel lists the open issue that was filed with the label',
      kind: 'valid',
      run: async ({ port }) => {
        const filed = await valueOfOp(
          port.fileIssue({ title: 'contract labelled', body: 'text', labels: ['priority:P0'] }),
        );
        const listed = await valueOfOp(port.issuesWithLabel('priority:P0', '2026-12-18T10:00:00Z'));
        return same(
          listed.filter((issue) => issue.number === filed.number).map((issue) => issue.open),
          [true],
        );
      },
    },
    {
      id: 'ADTK-5264-4',
      title: 'issuesWithLabel of a text that is no time fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port }) =>
        same(await failureOfOp(port.issuesWithLabel('priority:P0', 'no time')), 'tracker-error'),
    },
    {
      id: 'ADTK-5265-1',
      title: 'issueStanding answers an open issue with the login of its author',
      kind: 'valid',
      run: async ({ port, known }) => {
        const standing = await valueOfOp(port.issueStanding(known.issue));
        return same(
          [standing.open, standing.reopened, standing.author.length > 0],
          [true, false, true],
        );
      },
    },
    {
      id: 'ADTK-5265-2',
      title: 'issueStanding of an issue that is not there is a tracker error',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.issueStanding(known.missing)), 'tracker-error'),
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
      id: 'ADTK-66',
      title: 'labelTimes tracks each addition and removal and leaves unseen labels empty',
      kind: 'valid',
      run: async ({ port, known }) => {
        const n = known.issue;
        const label = 'contract:waiting';
        const read = async () => {
          const times = await valueOfOp(port.labelTimes(n, label));
          return [times.on !== undefined, times.off !== undefined];
        };
        const empty = await read();
        await valueOfOp(port.addLabel(n, label));
        const added = await read();
        await valueOfOp(port.removeLabel(n, label));
        return same(
          [empty, added, await read()],
          [
            [false, false],
            [true, false],
            [true, true],
          ],
        );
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
    issueReadFault(
      'ADTK-17',
      'a read that breaks fails with a TrackerError and the next read works again',
      (rig) => {
        rig.breakNext('issue');
      },
    ),
    {
      id: 'ADTK-18',
      title: 'a write that breaks fails with a TrackerError',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('postComment');
        return same(await failureOfOp(port.postComment(known.issue, 'lost')), 'tracker-error');
      },
    },
    issueReadFault(
      'ADTK-19',
      'a read that answers garbage fails with a TrackerError and the next read works again',
      (rig) => {
        rig.malformNext('issue');
      },
    ),
  ];
}
