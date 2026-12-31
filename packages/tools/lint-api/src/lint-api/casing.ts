import { publicNames } from '../lint-api-casing-names.ts';
import type { PublicName } from '../lint-api-casing-names.ts';
import { casingFix } from '../lint-api-casing-spelling.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';
import { isExempt, mirroredDeclarations } from './mirrors-tag.ts';

export const CASING_RULE = 'casing';

const ADVICE = '(initialisms in capitals, except at the start of a camelCase name; PC-063)';

function findingOf(found: PublicName, fix: string): ApiFinding {
  const { packageName, subpath, exportName, file, line, name } = found;
  return {
    rule: CASING_RULE,
    packageName,
    subpath,
    exportName,
    file,
    line,
    name,
    message: `breaks platform casing: write ${fix} ${ADVICE}`,
  };
}

export function checkCasing(api: PublicApi): readonly ApiFinding[] {
  const mirrored = mirroredDeclarations(api);
  const isReported = (found: PublicName): boolean =>
    !isExempt(findingOf(found, found.name), mirrored);
  return publicNames(api, isReported).flatMap((found) => {
    const fix = casingFix(found.written, found.casing);
    return fix === undefined ? [] : [findingOf(found, fix)];
  });
}

export const casing: ApiRule = Object.freeze({
  id: CASING_RULE,
  check: (api: PublicApi) => checkCasing(api),
});
