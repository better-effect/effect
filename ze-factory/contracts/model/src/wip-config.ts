export const DEFAULT_WIP_PUSH = false;
export const WIP_BRANCH_WORDS = 'wip/[1-9][0-9]*';
export const WIP_BRANCHES = 'refs/heads/wip/*';

const WIP_REF: Readonly<RegExp> = Object.freeze(/^refs\/heads\/wip\/([1-9][0-9]*)$/u);

export function wipBranchOf(issue: number): string {
  return `wip/${String(issue)}`;
}

export function issueOfWipRef(ref: string): number | undefined {
  const found = WIP_REF.exec(ref)?.[1];
  return found === undefined ? undefined : Number(found);
}
