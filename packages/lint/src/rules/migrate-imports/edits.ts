import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { AdditionPlan } from './plan.ts';
import type { DeadDeclaration } from './scan.ts';
import { firstInsertPosition, groupText, specifiersOf, withLineBreak } from './support.ts';
import type { Edit, Finding, ImportGroup } from './support.ts';

function groupLines(
  groups: readonly ImportGroup[],
  predicate: (group: ImportGroup) => boolean,
): string[] {
  const lines: string[] = [];
  for (const kind of ['type', 'value'] as const) {
    for (const group of groups.filter(
      (candidate) => candidate.kind === kind && predicate(candidate),
    )) {
      lines.push(groupText(group));
    }
  }
  return lines;
}

/** Text of the new import declarations: better-effect packages in order, then generated modules by specifier. */
export function importBlock(
  plan: AdditionPlan,
  packageOrder: readonly string[],
  eol: string,
): string {
  const groups = [...plan.newGroups.values()];
  const lines: string[] = [];
  for (const pkg of packageOrder) {
    lines.push(
      ...groupLines(
        groups,
        (group) => !group.generated && group.namespace === undefined && group.pkg === pkg,
      ),
    );
  }
  const namespaces = groups.filter((group) => group.namespace !== undefined);
  const generatedSources = [
    ...new Set(groups.filter((group) => group.generated).map((group) => group.source)),
  ].sort();
  for (const source of generatedSources) {
    lines.push(...groupLines(groups, (group) => group.generated && group.source === source));
  }
  lines.push(...namespaces.map(groupText));
  return lines.join(eol);
}

/** Where the import block goes: over a fully dead declaration, after the last import, or at the top. */
export function blockEdit(
  block: string,
  placed: NodeRecord | undefined,
  declarations: readonly NodeRecord[],
  body: readonly NodeRecord[],
  text: string,
  eol: string,
): Edit | undefined {
  if (block === '') return undefined;
  if (placed !== undefined) {
    const [start, end] = rangeOf(placed);
    return { start, end, text: block };
  }
  const last = declarations[declarations.length - 1];
  if (last !== undefined) {
    const end = rangeOf(last)[1];
    return { start: end, end, text: `${eol}${block}` };
  }
  const first = body[0];
  const position = first === undefined ? 0 : firstInsertPosition(text, rangeOf(first)[0]);
  return { start: position, end: position, text: `${block}${eol}` };
}

/** Rewrites of existing declarations that receive additional names. */
export function mergeEditsOf(
  sourceCode: SourceCode,
  mergeGroups: ReadonlyMap<NodeRecord, readonly string[]>,
): Map<NodeRecord, Edit> {
  const edits = new Map<NodeRecord, Edit>();
  for (const [declaration, names] of mergeGroups) {
    const specifiers = specifiersOf(declaration);
    const first = specifiers[0];
    const last = specifiers[specifiers.length - 1];
    if (first === undefined || last === undefined) continue;
    const texts = [
      ...specifiers.map((specifier) => sourceCode.getText(asNode(specifier))),
      ...names,
    ];
    edits.set(declaration, {
      start: rangeOf(first)[0],
      end: rangeOf(last)[1],
      text: texts.sort().join(', '),
    });
  }
  return edits;
}

function fullRemovalEdit(
  entry: DeadDeclaration,
  text: string,
  placed: NodeRecord | undefined,
  placeEdit: Edit | undefined,
): Edit {
  if (entry.declaration === placed && placeEdit !== undefined) return placeEdit;
  const [start, end] = rangeOf(entry.declaration);
  const lineEnd = withLineBreak(text, end);
  // A removed import at the top of the file, or after a blank line, takes the blank lines that follow it, so no double gap (T-1597).
  const afterBlank = start === 0 || /\n[ \t]*\r?\n$/.test(text.slice(0, start));
  const rest = afterBlank ? (/^(?:[ \t]*\r?\n)*/.exec(text.slice(lineEnd))?.[0].length ?? 0) : 0;
  return { start, end: lineEnd + rest, text: '' };
}

function partialRemovalEdit(sourceCode: SourceCode, entry: DeadDeclaration): Edit | undefined {
  const live = entry.specifiers.filter((specifier) => !entry.dead.includes(specifier));
  const first = entry.specifiers[0];
  const last = entry.specifiers[entry.specifiers.length - 1];
  if (first === undefined || last === undefined) return undefined;
  return {
    start: rangeOf(first)[0],
    end: rangeOf(last)[1],
    text: live.map((specifier) => sourceCode.getText(asNode(specifier))).join(', '),
  };
}

/** Rewrites of effect declarations that lose specifiers (or the whole declaration). */
export function declarationEditsOf(
  sourceCode: SourceCode,
  deadDeclarations: readonly DeadDeclaration[],
  placed: NodeRecord | undefined,
  placeEdit: Edit | undefined,
): Map<NodeRecord, Edit> {
  const edits = new Map<NodeRecord, Edit>();
  for (const entry of deadDeclarations) {
    const edit = entry.full
      ? fullRemovalEdit(entry, sourceCode.text, placed, placeEdit)
      : partialRemovalEdit(sourceCode, entry);
    if (edit !== undefined) edits.set(entry.declaration, edit);
  }
  return edits;
}

export function removalFindings(
  deadDeclarations: readonly DeadDeclaration[],
  declarationEdits: ReadonlyMap<NodeRecord, Edit>,
): Finding[] {
  const findings: Finding[] = [];
  for (const entry of deadDeclarations) {
    const edit = declarationEdits.get(entry.declaration);
    for (const specifier of entry.dead) {
      const local = asRecord(specifier['local'] as Node);
      findings.push({
        node: asNode(specifier),
        position: rangeOf(specifier)[0],
        messageId: 'autoRemoveSpecifier',
        data: { name: String(local['name']) },
        ...(edit === undefined ? {} : { edit }),
      });
    }
  }
  return findings;
}

export function additionFindings(
  plan: AdditionPlan,
  placeEdit: Edit | undefined,
  mergeEdits: ReadonlyMap<NodeRecord, Edit>,
): Finding[] {
  return plan.addFindings.map(({ node, name, source, group }) => {
    const edit = 'names' in group ? placeEdit : mergeEdits.get(group);
    return {
      node: asNode(node),
      position: rangeOf(node)[0],
      messageId: 'autoAddImport',
      data: { name, source },
      ...(edit === undefined ? {} : { edit }),
    };
  });
}
