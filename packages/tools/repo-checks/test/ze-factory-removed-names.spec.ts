import { afterEach, describe, expect, it } from '@rstest/core';
import { readSource, sourceFilesOf } from './support/ze-factory-scan.ts';
import { ZE_FACTORY_ROOT } from './support/ze-factory-tags.ts';
import { removeWorkspaces, workspaceWith } from './support/ze-factory-workspace.ts';

const REMOVED_NAMES: readonly (readonly [string, readonly string[]])[] = [
  ['contracts/model', ['GATE_FAULT_LIMIT', 'escalationDue', 'directorCause']],
  ['domain/claims', ['CLAIM_WAIT_MS', 'continueRun', 'recoverDecision']],
  ['adapters/telemetry', ['traceUsageEvents']],
  ['domain/director', ['requestStop', 'silentSaid', 'endPosted', 'postEndLine', 'traceExtra']],
  ['domain/heavy-queue', ['sequenceGapMs']],
  ['adapters/tracing', ['delayMs']],
];
const LIVE_USES: ReadonlySet<string> = new Set(['domain/director/src/wiring-deps.ts postEndLine']);

function wordsOf(text: string): ReadonlySet<string> {
  return new Set(text.match(/[$\w]+/gu));
}

function fileProblems(root: string, file: string, names: readonly string[]): readonly string[] {
  const source = readSource(root, file);
  if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
  const words = wordsOf(source.text);
  return names
    .filter((name) => words.has(name) && !LIVE_USES.has(`${file} ${name}`))
    .map((name) => `ze-factory/${file}: names ${name}`);
}

function removedNameProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return REMOVED_NAMES.flatMap(([folder, names]) => {
    const files = sourceFilesOf(root, folder);
    if (files.length === 0) return [`ze-factory/${folder}: no source file found`];
    return files.flatMap((file) => fileProblems(root, file, names));
  });
}

afterEach(() => {
  removeWorkspaces();
});

describe('names that no production code uses are gone from the runner packages', () => {
  it('[ZFN-01] no source file of the six packages names a removed export, field or option', () => {
    expect(removedNameProblems()).toStrictEqual([]);
  });

  it('[ZFN-02] [regression] a removed name is reported by file, a longer word and the live end line call are not, and a package with no source is reported', () => {
    const root = workspaceWith({
      'contracts/model/src/a.ts': 'export const GATE_FAULT_LIMIT = 2;\n// escalationDue\n',
      'domain/claims/src/a.ts': "export const CLAIM_WAIT_MS_2 = 'continueRun';\n",
      'adapters/telemetry/src/a.ts': 'export const traceUsageEventsOf = 1;\n',
      'domain/director/src/wiring-deps.ts': 'postEndLine(sweep);\nrequestStop();\n',
      'domain/director/src/wiring.ts': 'postEndLine(sweep);\n',
      'adapters/tracing/src/nested/a.ts': 'export const delayMsOf = 1;\n',
      'adapters/tracing/test/a.spec.ts': 'export const delayMs = 1;\n',
    });
    expect(removedNameProblems(root)).toStrictEqual([
      'ze-factory/contracts/model/src/a.ts: names GATE_FAULT_LIMIT',
      'ze-factory/contracts/model/src/a.ts: names escalationDue',
      'ze-factory/domain/claims/src/a.ts: names continueRun',
      'ze-factory/domain/director/src/wiring-deps.ts: names requestStop',
      'ze-factory/domain/director/src/wiring.ts: names postEndLine',
      'ze-factory/domain/heavy-queue: no source file found',
    ]);
  });
});
