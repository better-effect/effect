export const SECTION_START = '<!-- better-effect:start -->';
export const SECTION_END = '<!-- better-effect:end -->';

export type SectionEdit =
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'same' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'broken' };

const BYTE_ORDER_MARK = '\uFEFF';

function offsetsOf(text: string, marker: string): readonly number[] {
  const found: number[] = [];
  let start = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;
  while (start < text.length) {
    const end = text.indexOf('\n', start);
    const stop = end === -1 ? text.length : end;
    if (text.slice(start, stop).trimEnd() === marker) found.push(start);
    start = stop + 1;
  }
  return found;
}

const lineEndOf = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n');

export function replaceSection(text: string, section: string): SectionEdit {
  const starts = offsetsOf(text, SECTION_START);
  const ends = offsetsOf(text, SECTION_END);
  if (starts.length === 0 && ends.length === 0) return { kind: 'absent' };
  const [start] = starts;
  const [end] = ends;
  const isOnePair = starts.length === 1 && ends.length === 1;
  if (!isOnePair || start === undefined || end === undefined || end < start) {
    return { kind: 'broken' };
  }
  const placed = section.replaceAll('\n', lineEndOf(text));
  const next = `${text.slice(0, start)}${placed}${text.slice(end + SECTION_END.length)}`;
  return next === text ? { kind: 'same' } : { kind: 'changed', text: next };
}

export function appendSection(text: string, section: string): string {
  if (text === '' || text === BYTE_ORDER_MARK) return `${text}${section}\n`;
  const completed = text.endsWith('\n') ? text : `${text}${lineEndOf(text)}`;
  const lineEnd = lineEndOf(completed);
  const block = `${section.replaceAll('\n', lineEnd)}${lineEnd}`;
  return `${completed}${lineEnd}${block}`;
}
