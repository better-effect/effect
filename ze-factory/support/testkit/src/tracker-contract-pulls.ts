import type { MergeQueuePort, PullRequestPort } from '@better-effect/zf-ports';
import { failureOfOp, same, valueOfOp } from './tracker-contract-types.ts';
import type { ContractCase } from './tracker-contract-types.ts';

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
    {
      id: 'ADTK-36',
      title: 'a pull read that breaks fails with a TrackerError and the next read works again',
      kind: 'exceptional',
      run: async ({ port, known, breakNext }) => {
        breakNext('pull');
        const first = await failureOfOp(port.pull(known.pull));
        const second = (await valueOfOp(port.pull(known.pull))).number;
        return same([first, second], ['tracker-error', known.pull]);
      },
    },
    {
      id: 'ADTK-37',
      title:
        'a pull read that answers garbage fails with a TrackerError and the next read works again',
      kind: 'exceptional',
      run: async ({ port, known, malformNext }) => {
        malformNext('pull');
        const first = await failureOfOp(port.pull(known.pull));
        const second = (await valueOfOp(port.pull(known.pull))).number;
        return same([first, second], ['tracker-error', known.pull]);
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
        const second = (await valueOfOp(port.queueState(known.pull))).state.length > 0;
        return same([first, second], ['tracker-error', true]);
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
        const second = (await valueOfOp(port.queueState(known.pull))).state.length > 0;
        return same([first, second], ['tracker-error', true]);
      },
    },
  ];
}
