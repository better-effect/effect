export interface ChecklistItem {
  readonly ticked: boolean;
  readonly issues: readonly number[];
}

const BOX: Readonly<RegExp> = Object.freeze(/^(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s|$)/u);
const DEPENDENCY: Readonly<RegExp> = Object.freeze(
  /^(?:(?:[-*+]|\d+[.)])\s+)?(?:\*\*)?(?:Depends on|Blocked by)\b/iu,
);

export function checklistOf(body: string, splitDependencies = false): readonly ChecklistItem[] {
  const items: ChecklistItem[] = [];
  for (const raw of body.split(/\r?\n/u)) {
    const line = raw.replace(/^[\s>]+/u, '');
    const box = BOX.exec(line);
    if (!box && !DEPENDENCY.test(line)) continue;
    const issues = Array.from(line.matchAll(/(?<![\w./-])#([1-9]\d*)\b/gu), (m) => Number(m[1]));
    if (!box && splitDependencies) {
      for (const n of issues) items.push({ ticked: false, issues: [n] });
      continue;
    }
    if (box) items.push({ ticked: box[1] !== ' ', issues });
    else if (issues.length > 0) items.push({ ticked: false, issues });
  }
  return items;
}
