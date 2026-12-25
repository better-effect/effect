import type { ClaimRefsPort } from '@better-effect/zf-ports';
import { failureOfOp, same, valueOfOp } from './tracker-contract-types.ts';
import type { ContractCase } from './tracker-contract-types.ts';

const SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const CLAIM = 'claim/contract-1';
const FULL_CLAIM = `refs/heads/${CLAIM}`;

export function refsContract(): readonly ContractCase<ClaimRefsPort>[] {
  return [
    {
      id: 'ADTK-21',
      title: 'createRef answers created once and exists the second time, and claimRefs lists it',
      kind: 'valid',
      run: async ({ port }) => {
        const first = await valueOfOp(port.createRef(CLAIM, SHA));
        const second = await valueOfOp(port.createRef(CLAIM, SHA));
        const listed = (await valueOfOp(port.claimRefs())).includes(FULL_CLAIM);
        return same([first, second, listed], ['created', 'exists', true]);
      },
    },
    {
      id: 'ADTK-22',
      title: 'deleteRef answers deleted once and gone the second time',
      kind: 'valid',
      run: async ({ port }) => {
        await valueOfOp(port.createRef(CLAIM, SHA));
        const first = await valueOfOp(port.deleteRef(CLAIM));
        const second = await valueOfOp(port.deleteRef(CLAIM));
        return same([first, second], ['deleted', 'gone']);
      },
    },
    {
      id: 'ADTK-23',
      title: 'a ref outside the claim folder is not listed as a claim',
      kind: 'invalid',
      run: async ({ port }) => {
        await valueOfOp(port.createRef('feature/contract-1', SHA));
        const listed = (await valueOfOp(port.claimRefs())).some((ref) => ref.includes('feature/'));
        return same(listed, false);
      },
    },
    {
      id: 'ADTK-24',
      title: 'a createRef that breaks fails with a TrackerError and a retry creates the ref',
      kind: 'exceptional',
      run: async ({ port, breakNext }) => {
        breakNext('createRef');
        const first = await failureOfOp(port.createRef(CLAIM, SHA));
        const second = await valueOfOp(port.createRef(CLAIM, SHA));
        return same([first, second], ['tracker-error', 'created']);
      },
    },
    {
      id: 'ADTK-25',
      title: 'deleteRef of a ref that never existed answers gone',
      kind: 'exceptional',
      run: async ({ port }) => same(await valueOfOp(port.deleteRef('claim/never-made')), 'gone'),
    },
    {
      id: 'ADTK-26',
      title:
        'a claimRefs read that breaks fails with a TrackerError and the next read lists the claim',
      kind: 'exceptional',
      run: async ({ port, breakNext }) => {
        await valueOfOp(port.createRef(CLAIM, SHA));
        breakNext('claimRefs');
        const first = await failureOfOp(port.claimRefs());
        const second = (await valueOfOp(port.claimRefs())).includes(FULL_CLAIM);
        return same([first, second], ['tracker-error', true]);
      },
    },
  ];
}
