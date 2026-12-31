import type { MergeQueuePort, PullRequestPort } from '@better-effect/zf-ports';
import { failureOfOp, same, valueOfOp } from './tracker-contract-types.ts';
import type { ContractCase, ContractRig } from './tracker-contract-types.ts';

function pullReadFault(
  id: string,
  title: string,
  arm: (rig: ContractRig<PullRequestPort>) => void,
): ContractCase<PullRequestPort> {
  return {
    id,
    title,
    kind: 'exceptional',
    run: async (rig) => {
      arm(rig);
      const first = await failureOfOp(rig.port.pull(rig.known.pull));
      const second = (await valueOfOp(rig.port.pull(rig.known.pull))).number;
      return same([first, second], ['tracker-error', rig.known.pull]);
    },
  };
}

async function queueStateWorks(port: MergeQueuePort, pull: number): Promise<boolean> {
  return (await valueOfOp(port.queueState(pull))).state.length > 0;
}

export function pullContract(): readonly ContractCase<PullRequestPort>[] {
  return [
    {
      id: 'ADTK-31',
      title: 'pull answers the snapshot of a known pull with its number',
      kind: 'valid',
      run: async ({ port, known }) =>
        same((await valueOfOp(port.pull(known.pull))).number, known.pull),
    },
    {
      id: 'ADTK-32',
      title: 'an opened pull is found by its branch and markReady takes it out of draft',
      kind: 'valid',
      run: async ({ port, known }) => {
        const number = await valueOfOp(
          port.openPull({ branch: known.freeBranch, title: 'contract', body: 'text', draft: true }),
        );
        const found = await valueOfOp(port.openPullOf(known.freeBranch));
        await valueOfOp(port.markReady(number));
        const draft = (await valueOfOp(port.pull(number))).draft;
        return same([found === number, draft], [true, false]);
      },
    },
    {
      id: 'ADTK-33',
      title: 'openPullOf answers nothing for a branch without a pull',
      kind: 'valid',
      run: async ({ port, known }) =>
        same((await valueOfOp(port.openPullOf(known.freeBranch))) ?? null, null),
    },
    {
      id: 'ADTK-46',
      title:
        'endedPullOf answers nothing for a branch without a pull and for a branch whose pull is open',
      kind: 'valid',
      run: async ({ port, known }) => {
        const none = (await valueOfOp(port.endedPullOf(known.freeBranch))) === undefined;
        await valueOfOp(
          port.openPull({ branch: known.freeBranch, title: 'contract', body: 'text', draft: true }),
        );
        const open = (await valueOfOp(port.endedPullOf(known.freeBranch))) === undefined;
        return same([none, open], [true, true]);
      },
    },
    {
      id: 'ADTK-34',
      title: 'reading a pull that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.pull(known.missing)), 'tracker-error'),
    },
    {
      id: 'ADTK-35',
      title: 'markReady of a pull that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.markReady(known.missing)), 'tracker-error'),
    },
    pullReadFault(
      'ADTK-36',
      'a pull read that breaks fails with a TrackerError and the next read works again',
      (rig) => {
        rig.breakNext('pull');
      },
    ),
    pullReadFault(
      'ADTK-37',
      'a pull read that answers garbage fails with a TrackerError and the next read works again',
      (rig) => {
        rig.malformNext('pull');
      },
    ),
    {
      id: 'ADTK-38',
      title:
        'labelPull adds a stage label and removes another one, and pullLabels shows the other labels kept',
      kind: 'valid',
      run: async ({ port, known }) => {
        await valueOfOp(
          port.labelPull(known.pull, { add: ['scope:tools', 'stage:red'], remove: [] }),
        );
        await valueOfOp(
          port.labelPull(known.pull, { add: ['stage:green'], remove: ['stage:red'] }),
        );
        const view = await valueOfOp(port.pullLabels(known.pull));
        return same([view.state, view.labels.toSorted()], ['open', ['scope:tools', 'stage:green']]);
      },
    },
    {
      id: 'ADTK-39',
      title: 'pullLabels of a pull that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.pullLabels(known.missing)), 'tracker-error'),
    },
    {
      id: 'ADTK-30',
      title: 'a label write that breaks fails with a TrackerError and the labels can still be read',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('labelPull');
        const first = await failureOfOp(
          port.labelPull(known.pull, { add: ['stage:red'], remove: [] }),
        );
        const view = await valueOfOp(port.pullLabels(known.pull));
        return same([first, view.state], ['tracker-error', 'open']);
      },
    },
  ];
}

export function queueContract(): readonly ContractCase<MergeQueuePort>[] {
  return [
    {
      id: 'ADTK-41',
      title: 'queueState of a known pull answers a state and a head sha',
      kind: 'valid',
      run: async ({ port, known }) => {
        const queue = await valueOfOp(port.queueState(known.pull));
        return same([queue.state.length > 0, queue.headSha.length > 0], [true, true]);
      },
    },
    {
      id: 'ADTK-47',
      title: 'groupRuns of a known pull answers a list of runs',
      kind: 'valid',
      run: async ({ port, known }) =>
        same(
          Array.isArray(await valueOfOp(port.groupRuns(known.pull, '2026-12-18T10:00:00Z'))),
          true,
        ),
    },
    {
      id: 'ADTK-5264-1',
      title: 'mergeGroupRuns of a known time answers a list of runs',
      kind: 'valid',
      run: async ({ port }) =>
        same(Array.isArray(await valueOfOp(port.mergeGroupRuns('2026-12-18T10:00:00Z'))), true),
    },
    {
      id: 'ADTK-5264-2',
      title: 'mergeGroupRuns of a text that is no time fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port }) =>
        same(await failureOfOp(port.mergeGroupRuns('no time')), 'tracker-error'),
    },
    {
      id: 'ADTK-42',
      title: 'queuePull of a known pull completes',
      kind: 'valid',
      run: async ({ port, known }) => {
        await valueOfOp(port.queuePull(known.pull));
        return same(true, true);
      },
    },
    {
      id: 'ADTK-43',
      title: 'queueState of a pull that does not exist fails with a TrackerError',
      kind: 'invalid',
      run: async ({ port, known }) =>
        same(await failureOfOp(port.queueState(known.missing)), 'tracker-error'),
    },
    {
      id: 'ADTK-44',
      title: 'a queue write that breaks fails with a TrackerError and the state can still be read',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('enqueuePull');
        const first = await failureOfOp(port.enqueuePull(known.pull));
        return same([first, await queueStateWorks(port, known.pull)], ['tracker-error', true]);
      },
    },
    {
      id: 'ADTK-45',
      title:
        'a queue read that answers garbage fails with a TrackerError and the next read works again',
      kind: 'exceptional',
      run: async ({ port, known, malformNext }) => {
        malformNext('queueState');
        const first = await failureOfOp(port.queueState(known.pull));
        return same([first, await queueStateWorks(port, known.pull)], ['tracker-error', true]);
      },
    },
  ];
}
