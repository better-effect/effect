import { causeOf, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { EXIT_FAILURE, EXIT_PASS, EXIT_USAGE } from './constants.ts';
import { checkReleaseRecord } from './record.ts';
import type { RecordCheck } from './record.ts';
import { startCommand } from './start-command.ts';

const PACKAGES_FLAG = '--packages';
const TEMPLATE_FLAG = '--template';
const RECORDS_FLAG = '--records';
const USAGE = [
  'usage: release-record',
  `${PACKAGES_FLAG} <folder>...`,
  `${TEMPLATE_FLAG} <file>`,
  `${RECORDS_FLAG} <folder>`,
].join(' ');

interface RecordArgs {
  readonly packages: readonly string[];
  readonly template: string;
  readonly records: string;
}

function takePairs(args: readonly string[]): readonly (readonly [string, string])[] | undefined {
  if (args.length % 2 !== 0) return undefined;
  const pairs: (readonly [string, string])[] = [];
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (flag === undefined || value === undefined || value === '' || value.startsWith('--')) {
      return undefined;
    }
    pairs.push([flag, value]);
  }
  return pairs;
}

function assignOnce(current: string | undefined, value: string): string | undefined {
  return current === undefined ? value : undefined;
}

function argsOf(pairs: readonly (readonly [string, string])[]): RecordArgs | undefined {
  const packages: string[] = [];
  let template: string | undefined;
  let records: string | undefined;
  for (const [flag, value] of pairs) {
    if (flag === PACKAGES_FLAG) {
      packages.push(value);
      continue;
    }
    if (flag === TEMPLATE_FLAG) {
      template = assignOnce(template, value);
      if (template === undefined) return undefined;
      continue;
    }
    if (flag === RECORDS_FLAG) {
      records = assignOnce(records, value);
      if (records === undefined) return undefined;
      continue;
    }
    return undefined;
  }
  return completeArgs(packages, template, records);
}

function completeArgs(
  packages: readonly string[],
  template: string | undefined,
  records: string | undefined,
): RecordArgs | undefined {
  if (packages.length === 0 || template === undefined || records === undefined) return undefined;
  return { packages, template, records };
}

function recordArgs(args: readonly string[]): RecordArgs | undefined {
  const pairs = takePairs(args);
  return pairs === undefined ? undefined : argsOf(pairs);
}

function passLine(check: RecordCheck): string {
  if (check.file === undefined) return `${check.version} needs no record`;
  return `${check.file} is complete`;
}

function finish(check: RecordCheck): number {
  if (check.problems.length === 0) {
    console.log(passLine(check));
    return EXIT_PASS;
  }
  for (const problem of check.problems) console.error(problem);
  return EXIT_FAILURE;
}

const runRecord = (root: string, args: readonly string[]): Op<number> =>
  op('release-record-command')(async () => {
    const parsed = recordArgs(args);
    if (parsed === undefined) {
      console.error(USAGE);
      return Promise.resolve(EXIT_USAGE);
    }
    const check = checkReleaseRecord({
      root,
      groups: parsed.packages,
      template: parsed.template,
      records: parsed.records,
    });
    if (check.kind !== 'ok') {
      console.error(errorMessage(causeOf(check)));
      return Promise.resolve(EXIT_FAILURE);
    }
    return Promise.resolve(finish(check.value));
  });

startCommand(import.meta.filename, runRecord);
