import { valueOrThrow } from '../airlocks/unwrap-edge.ts';
import { CASING_ALLOW_FILE, readExceptions } from '../lint-api-casing-allow.ts';
import type { CasingException } from '../lint-api-casing-allow.ts';
import { publicNames } from '../lint-api-casing-names.ts';
import type { PublicName } from '../lint-api-casing-names.ts';
import { casingFix } from '../lint-api-casing-spelling.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

export const CASING_RULE = 'casing';

const WARNING_PREFIX = 'lint:api/casing warning:';
const ADVICE = '(initialisms in capitals, except at the start of a camelCase name; PC-063)';
const LIST_LINE = 1;
const NO_BINDING = Object.freeze({ packageName: '', subpath: '', exportName: '' });
const DAY_LENGTH = 'YYYY-MM-DD'.length;

interface Broken {
  readonly found: PublicName;
  readonly fix: string;
}

function brokenNames(api: PublicApi): readonly Broken[] {
  return publicNames(api).flatMap((found) => {
    const fix = casingFix(found.written, found.casing);
    return fix === undefined ? [] : [{ found, fix }];
  });
}

function covers(entry: CasingException, found: PublicName): boolean {
  return entry.file === found.file && entry.name === found.name;
}

function judge(
  { found, fix }: Broken,
  entry: CasingException | undefined,
  today: string,
): readonly ApiFinding[] {
  const { packageName, subpath, exportName, file, line, name } = found;
  const message = `breaks platform casing: write ${fix} ${ADVICE}`;
  const binding = { packageName, subpath, exportName };
  const finding: ApiFinding = { rule: CASING_RULE, ...binding, file, line, name, message };
  if (entry === undefined) return [finding];
  if (today <= entry.expires) {
    console.warn(
      `${WARNING_PREFIX} ${file} ${name} is excepted until ${entry.expires}: ${entry.reason}`,
    );
    return [];
  }
  return [{ ...finding, message: `${message}; its exception expired on ${entry.expires}` }];
}

function unused(entry: CasingException): ApiFinding {
  return {
    rule: CASING_RULE,
    ...NO_BINDING,
    file: CASING_ALLOW_FILE,
    line: LIST_LINE,
    name: entry.name,
    message: `no public name in ${entry.file} needs this exception: remove it (DL-152)`,
  };
}

export function checkCasing(api: PublicApi, today: string): readonly ApiFinding[] {
  const exceptions = valueOrThrow(readExceptions(api.root));
  const broken = brokenNames(api);
  const findings = broken.flatMap((one) =>
    judge(
      one,
      exceptions.find((entry) => covers(entry, one.found)),
      today,
    ),
  );
  const idle = exceptions.filter((entry) => !broken.some((one) => covers(entry, one.found)));
  return [...findings, ...idle.map(unused)];
}

export const casing: ApiRule = Object.freeze({
  id: CASING_RULE,
  check: (api: PublicApi) => checkCasing(api, new Date().toISOString().slice(0, DAY_LENGTH)),
});
