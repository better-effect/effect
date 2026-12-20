import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  importsOf,
  isUpward,
  ownerOf,
  scanLayers,
  sourcesOf,
} from './support/agent-director/layers.ts';
import type { Owner } from './support/agent-director/layers.ts';

const SOURCE = path.resolve(import.meta.dirname, '../agent-director/src');
const TELEMETRY_STEP = 'W1: the telemetry types move to ports';
const KNOWN: Readonly<Record<string, string>> = Object.freeze({
  'airlocks/files-io.ts (host-node) -> state-error.ts (state)': 'W1/W2: state-error moves to model',
  'attempt-ledger.ts (host-node) -> effect-ledger.ts (state)':
    'W1/W2: the ledger types move to model',
  'director-files.ts (host-node) -> state-schema.ts (state)':
    'W1/W2: the DirectorState schema moves to model',
  'loop-context.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'loop-slot.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'loop-work.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'steps.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'watch-slot.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'watch.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring-deps.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring-finish.ts (director) -> airlocks/attempts.ts (host-node)':
    'W5: deps.attempts becomes required and the CLI builds it',
  'wiring-finish.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring-jobs.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
});

const real = scanLayers(sourcesOf(SOURCE));

function sourcesWith(files: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
  return new Map(Object.entries(files));
}

const HARNESS_WORDS: Readonly<RegExp> = Object.freeze(/claude|codex|grok|opencode/iu);
const HARNESS_HOME = (file: string): boolean =>
  file.startsWith('harness/') || file === 'cli-harnesses.ts';

function namedOutside(sources: ReadonlyMap<string, string>): readonly string[] {
  return [...sources]
    .filter(([file, text]) => !HARNESS_HOME(file) && HARNESS_WORDS.test(text))
    .map(([file]) => file)
    .toSorted();
}

const IMPORT_TEXT = (target: string): string => `import type { X } from './${target}';\n`;

describe('layers: unit tests generated from this BDD description: Given the modules of ze-factory/legacy/agent-director/src and the package each one will move to, When the relative imports are scanned, Then every module has an owner (ADLY-01), the imports that point to a higher or forbidden sibling owner equal the explicit shrinking list of known edges, so a new upward import fails and a fixed edge left in the list fails too (ADLY-02), a claims module that imports the director and a harness that imports another harness are flagged while a downward import is not (ADLY-03), a module without an owner and an import of a missing file are reported and not skipped (ADLY-04), and no module outside the harness folder and the harness list names a harness (ADLY-05)', () => {
  it('[ADLY-01] every module of the agent-director has an owner and no import points to a missing file (valid)', () => {
    expect(real.unowned).toEqual([]);
    expect(real.missing).toEqual([]);
    expect(ownerOf('claim-types.ts')).toBe('claims');
    expect(ownerOf('sweep-lines.ts')).toBe('jobs');
  });

  it('[ADLY-02] the upward imports equal the known list, and each known edge names the step that removes it (valid)', () => {
    expect(real.upward).toEqual(Object.keys(KNOWN).toSorted());
    expect(Object.values(KNOWN).every((step) => /^(?:S3[a-e]|W[1-5]|S[4-7])/u.test(step))).toBe(
      true,
    );
  });

  it('[ADLY-03] an edge from claims to the director and an edge from one harness to another are flagged, a downward edge is not (invalid)', () => {
    const owners: Readonly<Record<string, Owner>> = {
      'claim.ts': 'claims',
      'steps.ts': 'director',
      'harness/opencode.ts': 'harness-opencode',
      'harness/claude.ts': 'harness-claude',
      'work-order.ts': 'work-order',
    };
    const found = scanLayers(
      sourcesWith({
        'claim.ts': IMPORT_TEXT('steps.ts'),
        'steps.ts': IMPORT_TEXT('claim.ts'),
        'harness/opencode.ts': IMPORT_TEXT('claude.ts'),
        'harness/claude.ts': '',
        'work-order.ts': "export { X } from './claim.ts';\n",
      }),
      (file) => owners[file],
    );
    expect(found.upward).toEqual([
      'claim.ts (claims) -> steps.ts (director)',
      'harness/opencode.ts (harness-opencode) -> harness/claude.ts (harness-claude)',
    ]);
    expect(isUpward('claims', 'director')).toBe(true);
    expect(isUpward('director', 'claims')).toBe(false);
    expect(isUpward('claims', 'claims')).toBe(false);
    expect(isUpward('herdr', 'model')).toBe(false);
    expect(isUpward('herdr', 'git')).toBe(true);
    expect(isUpward('cli', 'director')).toBe(false);
  });

  it('[ADLY-04] a module with no owner and an import of a missing file are reported, not skipped (exceptional)', () => {
    const found = scanLayers(
      sourcesWith({ 'stranger.ts': IMPORT_TEXT('ghost.ts'), 'steps.ts': '' }),
      (file) => (file === 'steps.ts' ? 'director' : undefined),
    );
    expect(found.unowned).toEqual(['stranger.ts']);
    expect(found.missing).toEqual(['stranger.ts -> ./ghost.ts']);
    expect(found.upward).toEqual([]);
    expect(
      importsOf(
        "import a from 'node:path';\nexport type { B } from '../up.ts';\nconst c = await import('./lazy.ts');\n",
      ),
    ).toEqual(['../up.ts', './lazy.ts']);
    expect(importsOf('')).toEqual([]);
  });

  it('[ADLY-05] no module outside the harness folder and the harness list of the command line names Claude, Codex, Grok or OpenCode (valid, invalid)', () => {
    const sources = sourcesOf(SOURCE);
    expect(sources.size).toBeGreaterThan(100);
    expect(namedOutside(sources)).toEqual([]);
    expect(
      namedOutside(
        sourcesWith({
          'steps.ts': "const a = 'Codex';\n",
          'summary.ts': 'const CLAUDE_X = 1;\n',
          'harness/codex.ts': "const a = 'codex';\n",
          'cli-harnesses.ts': "const a = 'grok';\n",
          'model.ts': 'const fine = 1;\n',
        }),
      ),
    ).toEqual(['steps.ts', 'summary.ts']);
  });
});
