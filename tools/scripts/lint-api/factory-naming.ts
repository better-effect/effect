import type { ApiRule } from '../lint-api.ts';

export const FACTORY_NAMING_RULE = 'factory-naming';

export const CREATE_PREFIX: RegExp = /^create(?:[A-Z0-9]|$)/;

export const factoryNaming: ApiRule = {
  id: FACTORY_NAMING_RULE,
  check: (api) => {
    notImplemented(api);
    return [];
  },
};
