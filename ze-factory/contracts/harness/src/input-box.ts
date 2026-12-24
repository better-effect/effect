export interface InputBoxShape {
  readonly open?: Readonly<RegExp>;
  readonly first: Readonly<RegExp>;
  readonly more: Readonly<RegExp>;
  readonly close: Readonly<RegExp>;
  readonly footerMax: number;
  readonly busy: readonly RegExp[];
}

export type InputBoxRead =
  | { readonly kind: 'box'; readonly text: string }
  | { readonly kind: 'other'; readonly why: string };

export const BUSY_ABOVE = 4;
export const SELECTOR_LINE: Readonly<RegExp> = Object.freeze(/^\s*│?\s*[❯›>]\s*\d+\.\s/u);

interface Found {
  readonly start: number;
  readonly text: string;
}

function fresh(pattern: Readonly<RegExp>): RegExp {
  return new RegExp(pattern.source, pattern.flags.replaceAll(/[gy]/gu, ''));
}

function groupOf(pattern: Readonly<RegExp>, line: string): string | undefined {
  const found = fresh(pattern).exec(line);
  if (found === null) return undefined;
  return (found[1] ?? '').trim();
}

function linesOf(screen: string): readonly string[] {
  const lines = screen.split(/\r?\n/u).map((line) => line.trimEnd());
  let end = lines.length;
  while (end > 0 && lines[end - 1] === '') end -= 1;
  return lines.slice(0, end);
}

function footerFits(lines: readonly string[], close: number, shape: InputBoxShape): boolean {
  return lines.slice(close + 1).filter((line) => line.trim() !== '').length <= shape.footerMax;
}

function boxAbove(
  lines: readonly string[],
  close: number,
  shape: InputBoxShape,
): Found | undefined {
  const parts: string[] = [];
  for (let at = close - 1; at >= 0; at -= 1) {
    const line = lines[at] ?? '';
    const first = groupOf(shape.first, line);
    if (first !== undefined) {
      const opened = shape.open === undefined || fresh(shape.open).test(lines[at - 1] ?? '');
      return opened ? { start: at, text: [first, ...parts].join(' ').trim() } : undefined;
    }
    const more = groupOf(shape.more, line);
    if (more === undefined) return undefined;
    parts.unshift(more);
  }
  return undefined;
}

function boxOf(lines: readonly string[], shape: InputBoxShape): Found | undefined {
  for (let close = lines.length - 1; close >= 0; close -= 1) {
    if (!fresh(shape.close).test(lines[close] ?? '')) continue;
    if (!footerFits(lines, close, shape)) return undefined;
    return boxAbove(lines, close, shape);
  }
  return undefined;
}

function busyIn(lines: readonly string[], shape: InputBoxShape): boolean {
  return lines.some((line) => shape.busy.some((pattern) => fresh(pattern).test(line)));
}

export function readInputBox(screen: string, shape: InputBoxShape): InputBoxRead {
  const lines = linesOf(screen);
  const found = boxOf(lines, shape);
  if (found === undefined) return { kind: 'other', why: 'no-input-box' };
  const around = lines.slice(Math.max(0, found.start - BUSY_ABOVE));
  if (around.some((line) => SELECTOR_LINE.test(line))) return { kind: 'other', why: 'selector' };
  if (busyIn(around, shape)) return { kind: 'other', why: 'busy' };
  return { kind: 'box', text: found.text };
}

export function squashed(text: string): string {
  return text.replaceAll(/\s+/gu, '');
}

export function inputBoxPart(shape: InputBoxShape | undefined): {
  readonly inputBox?: InputBoxShape;
} {
  return shape === undefined ? {} : { inputBox: shape };
}
