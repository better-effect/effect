import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isAwaitExpression,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isNamespaceImport,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
} from 'typescript';
import type { CallExpression, Node } from 'typescript';
import { compare } from './tests-read.ts';

// Assertion comparison (HM-01, section 7.2).

/** One assertion text that differs between the sides. */
export interface AssertionChange {
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

/** Result of the assertion check. */
export interface AssertionDiff {
  /** True when every assertion is the same or differs only where an Effect call was. */
  readonly unchanged: boolean;
  /** Changes that weaken or alter an assertion (a matcher, an argument, a removed or added assertion). */
  readonly changed: readonly AssertionChange[];
  /** Changes confined to sub-expressions that were Effect API calls; listed, not failed. */
  readonly allowed: readonly AssertionChange[];
}

/** Namespaces that count as Effect API when no import says otherwise. */
const EFFECT_NAMESPACES: readonly string[] = [
  'Effect',
  'Option',
  'Either',
  'Exit',
  'Duration',
  'Schedule',
  'Layer',
  'Cause',
  'Context',
  'Data',
  'Stream',
  'Chunk',
  'Fiber',
  'Ref',
  'Match',
  'Scope',
  'Metric',
  'Config',
  'Clock',
];

const ASSERTION_ROOT = /^(expect|assert\w*)$/;

/** The identifier at the start of a call or property chain, when there is one. */
function chainRoot(node: Node): string | undefined {
  let current: Node = node;
  for (;;) {
    if (isIdentifier(current)) return current.text;
    if (
      isCallExpression(current) ||
      isPropertyAccessExpression(current) ||
      isElementAccessExpression(current) ||
      isNonNullExpression(current) ||
      isParenthesizedExpression(current) ||
      isAwaitExpression(current)
    ) {
      current = current.expression;
    } else {
      return undefined;
    }
  }
}

/** True when `node` is the object of a larger call or property chain. */
function growsUpward(node: Node): boolean {
  const { parent } = node;
  return (
    (isPropertyAccessExpression(parent) && parent.expression === node) ||
    (isElementAccessExpression(parent) && parent.expression === node) ||
    (isCallExpression(parent) && parent.expression === node) ||
    (isNonNullExpression(parent) && parent.expression === node)
  );
}

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** An assertion call chain with the source ranges of the Effect API calls inside it. */
interface Assertion {
  readonly text: string;
  readonly masked: readonly (readonly [number, number])[];
}

function effectNames(source: Node): ReadonlySet<string> {
  const names = new Set(EFFECT_NAMESPACES);
  const visit = (node: Node): void => {
    if (
      isImportDeclaration(node) &&
      /^(effect|@effect\/)/.test(node.moduleSpecifier.getText().slice(1))
    ) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && isNamespaceImport(bindings)) names.add(bindings.name.text);
      if (bindings !== undefined && isNamedImports(bindings)) {
        for (const element of bindings.elements) names.add(element.name.text);
      }
    }
    forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function assertionsOf(file: string, text: string): readonly Assertion[] {
  const source = createSourceFile(file, text, ScriptTarget.Latest, true);
  const names = effectNames(source);
  const found: Assertion[] = [];
  const collectMasks = (root: Node, base: number): readonly (readonly [number, number])[] => {
    const ranges: (readonly [number, number])[] = [];
    const walk = (node: Node): void => {
      if (isCallExpression(node)) {
        const rootName = chainRoot(node.expression);
        if (
          rootName !== undefined &&
          names.has(rootName) &&
          isPropertyAccessExpression(node.expression)
        ) {
          ranges.push([node.getStart() - base, node.getEnd() - base]);
          return;
        }
      }
      forEachChild(node, walk);
    };
    forEachChild(root, walk);
    return ranges;
  };
  const visit = (node: Node): void => {
    if (isCallExpression(node) && !growsUpward(node)) {
      const rootName = chainRoot(node);
      if (rootName !== undefined && ASSERTION_ROOT.test(rootName)) {
        const call: CallExpression = node;
        found.push({ text: call.getText(), masked: collectMasks(call, call.getStart()) });
      }
    }
    forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** True when `after` equals `before` except inside the masked ranges of `before`. */
function differsOnlyInMasks(before: Assertion, after: Assertion): boolean {
  if (before.masked.length === 0) return false;
  const segments: string[] = [];
  let cursor = 0;
  for (const [start, end] of before.masked) {
    segments.push(squash(before.text.slice(cursor, start)));
    cursor = end;
  }
  segments.push(squash(before.text.slice(cursor)));
  const target = squash(after.text);
  const first = segments[0] ?? '';
  const last = segments[segments.length - 1] ?? '';
  if (!target.startsWith(first)) return false;
  let position = first.length;
  for (const middle of segments.slice(1, -1)) {
    const found = target.indexOf(middle, position);
    if (found < 0) return false;
    position = found + middle.length;
  }
  return target.length - last.length >= position && target.endsWith(last);
}

interface Pair {
  readonly before?: Assertion;
  readonly after?: Assertion;
}

const sameText = (a: Assertion | undefined, b: Assertion | undefined): boolean =>
  a !== undefined && b !== undefined && squash(a.text) === squash(b.text);

type Table = readonly (readonly number[])[];

const cell = (table: Table, i: number, j: number): number => table[i]?.[j] ?? 0;

/** Longest-common-subsequence lengths of the suffixes `before[i..]` and `after[j..]`. */
function lcsTable(before: readonly Assertion[], after: readonly Assertion[]): Table {
  const table: number[][] = Array.from({ length: before.length + 1 }, () =>
    Array.from({ length: after.length + 1 }, () => 0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      const row = table[i] ?? [];
      row[j] = sameText(before[i], after[j])
        ? cell(table, i + 1, j + 1) + 1
        : Math.max(cell(table, i + 1, j), row[j + 1] ?? 0);
    }
  }
  return table;
}

/** Pairs the two sides of a gap by position; the longer side's extras stay unpaired. */
function pairGap(before: readonly Assertion[], after: readonly Assertion[]): readonly Pair[] {
  const pairs: Pair[] = [];
  for (let k = 0; k < Math.max(before.length, after.length); k += 1) {
    const was = before[k];
    const now = after[k];
    pairs.push({
      ...(was === undefined ? {} : { before: was }),
      ...(now === undefined ? {} : { after: now }),
    });
  }
  return pairs;
}

/** Pairs two assertion lists in order: identical texts are kept as anchors (longest common subsequence), the gaps between anchors pair up. */
function align(before: readonly Assertion[], after: readonly Assertion[]): readonly Pair[] {
  const table = lcsTable(before, after);
  const pairs: Pair[] = [];
  let i = 0;
  let j = 0;
  let gapBefore: Assertion[] = [];
  let gapAfter: Assertion[] = [];
  while (i < before.length || j < after.length) {
    const was = before[i];
    const now = after[j];
    if (sameText(was, now)) {
      pairs.push(...pairGap(gapBefore, gapAfter));
      gapBefore = [];
      gapAfter = [];
      i += 1;
      j += 1;
    } else if (
      was !== undefined &&
      (now === undefined || cell(table, i + 1, j) >= cell(table, i, j + 1))
    ) {
      gapBefore.push(was);
      i += 1;
    } else if (now !== undefined) {
      gapAfter.push(now);
      j += 1;
    }
  }
  pairs.push(...pairGap(gapBefore, gapAfter));
  return pairs;
}

/** Records one aligned pair in `changed`, or in `allowed` when only Effect calls differ. */
function classify(
  file: string,
  pair: Pair,
  changed: AssertionChange[],
  allowed: AssertionChange[],
): void {
  const entry: AssertionChange = {
    file,
    before: squash(pair.before?.text ?? ''),
    after: squash(pair.after?.text ?? ''),
  };
  const onlyEffect =
    pair.before !== undefined &&
    pair.after !== undefined &&
    differsOnlyInMasks(pair.before, pair.after);
  (onlyEffect ? allowed : changed).push(entry);
}

/** Compares every `expect(...)` and `assert...(...)` call text of the test files (path to text) of both sides. */
export function assertionsUnchanged(
  beforeFiles: Readonly<Record<string, string>>,
  afterFiles: Readonly<Record<string, string>>,
): AssertionDiff {
  const changed: AssertionChange[] = [];
  const allowed: AssertionChange[] = [];
  const files = [...new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)])].sort(
    compare,
  );
  for (const file of files) {
    const before = assertionsOf(file, beforeFiles[file] ?? '');
    const after = assertionsOf(file, afterFiles[file] ?? '');
    for (const pair of align(before, after)) classify(file, pair, changed, allowed);
  }
  return { unchanged: changed.length === 0, changed, allowed };
}
