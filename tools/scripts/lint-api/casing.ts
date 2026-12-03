import type { ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

/** The casing findings of the public names, judged against the exception list on the day `today`. */
export const checkCasing: (api: PublicApi, today: string) => readonly ApiFinding[] = () => {
  throw new Error('not implemented');
};

/** `lint:api/casing` (PC-063). */
export const casing: ApiRule = {
  id: '',
  check: () => {
    throw new Error('not implemented');
  },
};
