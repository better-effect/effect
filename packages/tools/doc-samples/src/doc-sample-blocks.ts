import { Parser } from 'commonmark';
import ts from 'typescript';
import {
  DEFAULT_EXPECTED_EXIT,
  EXIT_MARKER_PATTERN,
  FOREIGN_LANGUAGES,
  FRAGMENT_MARKER,
  languageMessage,
  markerMessage,
  MAX_EXIT_CODE,
  MIN_EXIT_CODE,
  REFERENCE_MARKER,
  RUN_LANGUAGES,
} from './doc-sample-model.ts';
import type { DocSample, PageScan, SampleProblem } from './doc-sample-model.ts';

export interface FencedBlock {
  readonly info: string;
  readonly text: string;
  readonly openingLine: number;
}

export interface SwitchShape {
  readonly line: number;
  readonly labels: readonly string[];
}

export interface CallShape {
  readonly line: number;
  readonly callee: string;
  readonly firstText: string;
}

export interface WildcardShape {
  readonly line: number;
}

export interface SampleShapes {
  readonly switches: readonly SwitchShape[];
  readonly calls: readonly CallShape[];
  readonly wildcards: readonly WildcardShape[];
}

export function fencedBlocks(page: string): readonly FencedBlock[] {
  const walker = new Parser().parse(page).walker();
  const blocks: FencedBlock[] = [];
  for (let step = walker.next(); step !== null; step = walker.next()) {
    const { type, info, literal, sourcepos } = step.node;
    if (type !== 'code_block' || info === null || info === '') continue;
    blocks.push({ info, text: literal ?? '', openingLine: sourcepos[0][0] });
  }
  return blocks;
}

function caseLabels({ caseBlock }: ts.SwitchStatement): readonly string[] {
  return caseBlock.clauses.flatMap((clause) =>
    ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)
      ? [clause.expression.text]
      : [],
  );
}

function literalCall(call: ts.CallExpression, line: number): readonly CallShape[] {
  const [first] = call.arguments;
  if (!ts.isIdentifier(call.expression) || first === undefined) return [];
  if (!ts.isStringLiteralLike(first)) return [];
  return [{ line, callee: call.expression.text, firstText: first.text }];
}

function isWildcard(node: ts.Node): boolean {
  if (ts.isImportDeclaration(node)) {
    const bindings = node.importClause?.namedBindings;
    return bindings !== undefined && ts.isNamespaceImport(bindings);
  }
  if (!ts.isExportDeclaration(node)) return false;
  return node.exportClause === undefined || ts.isNamespaceExport(node.exportClause);
}

export function sampleShapes(fileName: string, code: string): SampleShapes {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
  const switches: SwitchShape[] = [];
  const calls: CallShape[] = [];
  const wildcards: WildcardShape[] = [];
  const lineOf = (node: ts.Node): number =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isSwitchStatement(node)) {
      switches.push({ line: lineOf(node), labels: caseLabels(node) });
    }
    if (ts.isCallExpression(node)) calls.push(...literalCall(node, lineOf(node)));
    if (isWildcard(node)) wildcards.push({ line: lineOf(node) });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { switches, calls, wildcards };
}

const NO_SAMPLES: PageScan = Object.freeze({
  samples: Object.freeze([]),
  problems: Object.freeze([]),
  references: 0,
});

const REFERENCE_BLOCK: PageScan = Object.freeze({ ...NO_SAMPLES, references: 1 });

const problemOf = (
  file: string,
  line: number,
  kind: SampleProblem['kind'],
  message: string,
): PageScan => ({ samples: [], problems: [{ file, line, kind, message }], references: 0 });

function exitCodeOf(word: string): number | undefined {
  const digits = EXIT_MARKER_PATTERN.exec(word)?.[1];
  const code = digits === undefined ? Number.NaN : Number(digits);
  return code >= MIN_EXIT_CODE && code <= MAX_EXIT_CODE ? code : undefined;
}

function sampleOf(
  file: string,
  { openingLine, text }: FencedBlock,
  mode: DocSample['mode'],
  expectedExit: number,
): PageScan {
  const sample = { page: file, line: openingLine, code: text, mode, expectedExit };
  return text === '' ? NO_SAMPLES : { samples: [sample], problems: [], references: 0 };
}

function scanBlock(file: string, block: FencedBlock): PageScan {
  const [language = '', ...words] = block.info.split(/\s+/u).filter((word) => word !== '');
  if (FOREIGN_LANGUAGES.includes(language)) {
    return problemOf(file, block.openingLine, 'language', languageMessage(language));
  }
  if (!RUN_LANGUAGES.includes(language)) return NO_SAMPLES;
  if (words.length === 0) return sampleOf(file, block, 'run', DEFAULT_EXPECTED_EXIT);
  return markedScan(file, block, words);
}

function markedScan(file: string, block: FencedBlock, words: readonly string[]): PageScan {
  const single = words.length === 1 ? words[0] : undefined;
  if (single === FRAGMENT_MARKER) {
    return sampleOf(file, block, 'fragment', DEFAULT_EXPECTED_EXIT);
  }
  if (single === REFERENCE_MARKER) return REFERENCE_BLOCK;
  const code = single === undefined ? undefined : exitCodeOf(single);
  return code === undefined
    ? problemOf(file, block.openingLine, 'marker', markerMessage(words.join(' ')))
    : sampleOf(file, block, 'run', code);
}

export function samplesOfPage(file: string, text: string): PageScan {
  const scans = fencedBlocks(text).map((block) => scanBlock(file, block));
  return {
    samples: scans.flatMap((scan) => scan.samples),
    problems: scans.flatMap((scan) => scan.problems),
    references: scans.reduce((total, scan) => total + scan.references, 0),
  };
}
