// `lint:api/casing` (PC-063): a public export or member is cased as on the platform. A name that broke
// the rule when the rule arrived is tolerated through a dated exception (DL-152).
import { CASING_ALLOW_FILE, readExceptions } from '../lint-api-casing-allow.ts';
import type { CasingException } from '../lint-api-casing-allow.ts';
import { publicNames } from '../lint-api-casing-names.ts';
import type { PublicName } from '../lint-api-casing-names.ts';
import { casingFix } from '../lint-api-casing-spelling.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

/** The id of the rule. */
export const CASING_RULE = 'casing';

const WARNING_PREFIX = 'lint:api/casing warning:';
const ADVICE = '(initialisms in capitals, except at the start of a camelCase name; PC-063)';
const LIST_LINE = 1;
const DAY_LENGTH = 'YYYY-MM-DD'.length;

/** A public name that is not cased as it may be, and the spelling to write. */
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

/** The finding of a broken name; none, but a warning, while its exception holds. */
function judge(
  { found, fix }: Broken,
  entry: CasingException | undefined,
  today: string,
): readonly ApiFinding[] {
  const { file, line, name } = found;
  const message = `breaks platform casing: write ${fix} ${ADVICE}`;
  const finding: ApiFinding = { rule: CASING_RULE, file, line, name, message };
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
    file: CASING_ALLOW_FILE,
    line: LIST_LINE,
    name: entry.name,
    message: `no public name in ${entry.file} needs this exception: remove it (DL-152)`,
  };
}

/** The casing findings of the public names, judged against the exception list on the day `today`. */
export function checkCasing(api: PublicApi, today: string): readonly ApiFinding[] {
  const exceptions = readExceptions(api.root);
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

/** `lint:api/casing` (PC-063). */
export const casing: ApiRule = {
  id: CASING_RULE,
  check: (api) => checkCasing(api, new Date().toISOString().slice(0, DAY_LENGTH)),
};
