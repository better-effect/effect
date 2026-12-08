import type { ApiRule, PublicApi } from '../lint-api.ts';

export interface OptionMember {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

export function optionMembers(api: PublicApi): readonly OptionMember[] {
  throw notImplemented(api);
}

export const noNegativeOption: ApiRule = {
  id: 'no-negative-option',
  check: (api) => {
    throw notImplemented(api);
  },
};
