import { withoutFooter } from '@better-effect/zf-process-rules';
import { checklistOf, isTaskBox } from './checklist.ts';
import { speaksOfClose } from './person-text.ts';

const CLOSES: readonly Readonly<RegExp>[] = Object.freeze([
  /^Close after every child has evidence\.$/u,
  /^Close after every open child has evidence on main\.$/u,
]);
const WORDS: Readonly<RegExp> = Object.freeze(
  /\b(?:done when|definition of done|acceptance|approv\w*|measur\w*|verif\w*|integration checks?|sign[ -]?off|must|person|todo|until|unless|wait\w*|finish\w*|ends|ask\w*|leav\w*|open points|owner\s+\w+)\b/iu,
);
const KNOWN: Readonly<RegExp> = Object.freeze(
  /^(?:what|why|goal|children|sub-issues|tasks|state of \d+ \w+ \d{4})$/iu,
);
const REFS: Readonly<RegExp> = Object.freeze(/^(?:links|related|out of scope)$/iu);
const LIST: Readonly<RegExp> = Object.freeze(/^(?:[-*+]|\d+[.)])\s+|\|.*\|/u);
const BOLD: Readonly<RegExp> = Object.freeze(/^\*\*(?!P\d+\b)[^*\n]+(?::\*\*|\*\*:)/u);
interface Part {
  readonly heading: string;
  readonly lines: string[];
}

function headingOf(line: string, next: string): string | undefined {
  if (/^#{1,6}\s/u.test(line)) return line.replace(/^#+\s+/u, '');
  if (/^\*\*[^*]+\*\*$/u.test(line) && !/^\*\*P\d+\b/u.test(line)) return line.slice(2, -2);
  if (/^<h[1-6]\b/iu.test(line)) return line.replaceAll(/<[^>]+>/gu, '');
  if (line !== '' && /^(?:-{3,}|={3,})$/u.test(next)) return line;
  return undefined;
}

function partsOf(title: string, body: string): readonly Part[] {
  const lines = withoutFooter(body)
    .split(/\r?\n/u)
    .map((line) => line.trim());
  let part: Part = { heading: 'What', lines: [] };
  const parts: Part[] = [{ heading: 'What', lines: [title] }, part];
  for (const [index, line] of lines.entries()) {
    if (line === '' || /^(?:-{3,}|={3,})$/u.test(line)) continue;
    const heading = headingOf(line, lines[index + 1] ?? '');
    if (heading === undefined) part.lines.push(line);
    else {
      part = { heading, lines: [] };
      parts.push(part);
    }
  }
  return parts;
}
function instruction(line: string, references: boolean): boolean {
  if (isTaskBox(line)) return false;
  if (speaksOfClose(line, CLOSES)) return true;
  if (references) return false;
  const dependency = checklistOf(line).length > 0;
  return (
    (!dependency && (LIST.test(line) || BOLD.test(line))) ||
    WORDS.test(
      line
        .replaceAll('The owner accepted the map of this track (DL-578).', '')
        .replaceAll('At most one live owner can mutate an issue across all stages.', ''),
    )
  );
}
function openLine({ heading, lines }: Part): string | undefined {
  const key = heading
    .replace(/^[^\p{L}\d]+/u, '')
    .replace(/\s*\([^()]*\)$/u, '')
    .trim();
  const references = REFS.test(key);
  if (WORDS.test(heading) || speaksOfClose(heading, CLOSES)) return lines[0] ?? heading;
  if (!references && !KNOWN.test(key)) return lines[0] ?? heading;
  const found = lines.find((line) => instruction(line, references));
  if (found !== undefined) return found;
  const prose = lines.filter((line) => !isTaskBox(line)).join('\n');
  if (speaksOfClose(prose, CLOSES)) return lines[0];
  return undefined;
}
export function openPartOf({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}): string | undefined {
  const parts = partsOf(title, body);
  const ordered = parts.toSorted(
    (a, b) => Number(WORDS.test(b.heading)) - Number(WORDS.test(a.heading)),
  );
  for (const part of ordered) {
    const line = openLine(part);
    if (line !== undefined) return line;
  }
  return undefined;
}
