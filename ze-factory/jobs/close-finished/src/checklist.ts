export interface ChecklistItem {
  readonly ticked: boolean;
  readonly issues: readonly number[];
}

const BOX: Readonly<RegExp> = Object.freeze(/^(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s|$)/u);
const DEPENDENCY: Readonly<RegExp> = Object.freeze(
  /^(?:(?:[-*+]|\d+[.)])\s+)?(?:\*\*)?(?:Depends on|Blocked by)\b/iu,
);

const AMBIGUOUS_RANGE: Readonly<RegExp> = Object.freeze(/#\d+\s*(?:[-–—]|\.{2,3})\s*#?\d+/u);

export function isTaskBox(line: string): boolean {
  return BOX.test(line.replace(/^[\s>]+/u, ''));
}

function references(line: string): number[] {
  return Array.from(line.matchAll(/(?<![\w.])#([1-9]\d*)\b/gu), (m) => Number(m[1]));
}

export function checklistOf(body: string, splitDependencies = false): readonly ChecklistItem[] {
  const items: ChecklistItem[] = [];
  for (const raw of body.split(/\r?\n/u)) {
    const line = raw.replace(/^[\s>]+/u, '');
    const box = BOX.exec(line);
    if (!box && !DEPENDENCY.test(line)) continue;
    const issues = references(line);
    if (AMBIGUOUS_RANGE.test(line)) {
      items.push({ ticked: false, issues: [] });
      continue;
    }
    if (box) items.push({ ticked: box[1] !== ' ', issues });
    else if (splitDependencies) items.push(...issues.map((n) => ({ ticked: false, issues: [n] })));
    else if (issues.length > 0) items.push({ ticked: false, issues });
  }
  return items;
}
