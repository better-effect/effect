import { describe, expect, it } from '@rstest/core';
import {
  airlockFiles,
  isCauseSwitch,
  isKernelResult,
  isKindRethrow,
  nodesOf,
  onlyForwards,
  parsed,
  parsedText,
  sourceFiles,
} from './support/source-scan.ts';

const FORWARDING_UNWRAP =
  'export function run(result: Result<string, Error>): string { return unwrap(result); }';
const FORWARDING_GUARD =
  'export function isName(node: ts.Node): node is ts.Identifier { return ts.isIdentifier(node); }';
const RENAMED_UNWRAP = 'export const take = unwrap;';
const REEXPORT_ONLY = "export { unwrap } from '@better-effect/core';";
const ARROW_GUARD = 'export const isName = (node: ts.Node) => ts.isIdentifier(node);';
const REAL_AIRLOCK =
  "export function readText(file: string): string { return readFileSync(file, 'utf8'); }";
const MIXED_AIRLOCK = `${FORWARDING_GUARD}\n${REAL_AIRLOCK}`;
const GUARD_WITH_EXTRA_WORK =
  "export function isName(node: ts.Node): boolean { return ts.isIdentifier(node) && node.text !== ''; }";
const NO_EXPORTS = 'const local = 1;';
const FORWARDER_WITH_TYPE = `${FORWARDING_UNWRAP}\nexport interface Shape { readonly size: number }`;

const CAUSE_SWITCH = `
function cause(result: Failed): unknown {
  switch (result.kind) {
    case 'failure': return result.error;
    case 'defect': return result.defect;
    case 'aborted': return result.reason;
  }
}`;
const MESSAGE_SWITCH = `
function message(result: Failed): string {
  switch (result.kind) {
    case 'failure': return 'failed';
    case 'defect': return 'defect';
    case 'aborted': return 'aborted';
  }
}`;
const TWO_CASE_SWITCH = `
function cause(result: Failed): unknown {
  switch (result.kind) {
    case 'failure': return result.error;
    case 'defect': return result.defect;
  }
}`;
const KIND_RETHROW = 'function rethrow(result: Failed): never { return unreachable(result.kind); }';
const MESSAGE_RETHROW = 'function rethrow(): never { return unreachable(`bad ${result.kind}`); }';
const CAUSE_RETHROW = 'function rethrow(result: Failed): never { return panic(causeOf(result)); }';
const PLAIN_UNREACHABLE = "function rethrow(): never { return unreachable('never'); }";

const has = (text: string, test: (node: ReturnType<typeof nodesOf>[number]) => boolean): boolean =>
  nodesOf(parsedText('sample.ts', text)).some(test);

describe('[airlock-cleanup] source scans', () => {
  it('[ACL-80] no airlock file only re-exports or renames unwrap, or only forwards ts.is guards', () => {
    const offenders = airlockFiles().filter((file) => onlyForwards(parsed(file)));
    expect(offenders).toStrictEqual([]);
  });

  it('[ACL-80] the scan sees a forwarder of unwrap, of a ts guard, a renamed unwrap and a re-export list', () => {
    for (const text of [
      FORWARDING_UNWRAP,
      FORWARDING_GUARD,
      RENAMED_UNWRAP,
      REEXPORT_ONLY,
      ARROW_GUARD,
    ]) {
      expect(onlyForwards(parsedText('sample.ts', text))).toBe(true);
    }
  });

  it('[ACL-80] the scan accepts a file with real work, a guard with extra work and a file with no export', () => {
    for (const text of [
      REAL_AIRLOCK,
      MIXED_AIRLOCK,
      GUARD_WITH_EXTRA_WORK,
      NO_EXPORTS,
      FORWARDER_WITH_TYPE,
    ]) {
      expect(onlyForwards(parsedText('sample.ts', text))).toBe(false);
    }
  });

  it('[ACL-80] the scan reaches the airlock folders of the packages, the tool packages and the scripts', () => {
    expect(airlockFiles()).toEqual(
      expect.arrayContaining([
        'packages/cli/src/airlocks/attempt.ts',
        'packages/tools/banned-words/src/airlocks/banned-words-io.ts',
        'tools/scripts/airlocks/script-io.ts',
      ]),
    );
    expect(sourceFiles()).toContain('packages/kernel/src/result.ts');
    expect(sourceFiles().filter((file) => file.endsWith('.spec.ts'))).toStrictEqual([]);
  });

  it('[ACL-81] no source file outside kernel result.ts has a switch on kind whose failure, defect and aborted cases return error, defect and reason', () => {
    const offenders = sourceFiles()
      .filter((file) => !isKernelResult(file))
      .filter((file) => nodesOf(parsed(file)).some(isCauseSwitch));
    expect(offenders).toStrictEqual([]);
  });

  it('[ACL-81] the scan sees a cause switch and ignores a message switch and a switch with two cases', () => {
    expect(has(CAUSE_SWITCH, isCauseSwitch)).toBe(true);
    expect(has(MESSAGE_SWITCH, isCauseSwitch)).toBe(false);
    expect(has(TWO_CASE_SWITCH, isCauseSwitch)).toBe(false);
  });

  it('[ACL-82] no source file rethrows with unreachable of a kind', () => {
    const offenders = sourceFiles().filter((file) => nodesOf(parsed(file)).some(isKindRethrow));
    expect(offenders).toStrictEqual([]);
  });

  it('[ACL-82] the scan sees unreachable of a kind and ignores a template message, causeOf and a plain text', () => {
    expect(has(KIND_RETHROW, isKindRethrow)).toBe(true);
    expect(has(MESSAGE_RETHROW, isKindRethrow)).toBe(false);
    expect(has(CAUSE_RETHROW, isKindRethrow)).toBe(false);
    expect(has(PLAIN_UNREACHABLE, isKindRethrow)).toBe(false);
  });
});
