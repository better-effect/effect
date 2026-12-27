import { onExitCodeHits, onExitHit } from './code-hits.ts';
import { CODE_FENCE_LANGUAGES, FENCE_MARKER, OWN_SCOPE, PLAIN_WORDS, SCOPE_CALL } from './model.ts';
import type { BannedWord, Hit } from './model.ts';

interface OpenFence {
  readonly marker: string;
  readonly language: string;
  readonly start: number;
}

function blank(part: string): string {
  return ' '.repeat(part.length);
}

export function maskAllowed(text: string, word: BannedWord): string {
  let withoutPhrases = text.toLowerCase();
  for (const phrase of word.allowedPhrases) {
    withoutPhrases = withoutPhrases.split(phrase.toLowerCase()).join(blank(phrase));
  }
  const withoutModules = withoutPhrases.replaceAll(
    /(?:\b(?:import|export)\b[^'"]*?\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(['"])([^'"]+)\1/g,
    (whole: string, _quote: string, specifier: string) =>
      specifier.startsWith('.') || specifier.startsWith(OWN_SCOPE) ? whole : blank(whole),
  );
  return withoutModules.replaceAll(/@[\w.~-]+\/[\w.~-]+/g, (name: string) =>
    name.startsWith(OWN_SCOPE) ? name : blank(name),
  );
}

export function proseHits(file: string, lines: readonly string[], firstLine: number): Hit[] {
  const hits: Hit[] = [];
  for (const [index, text] of lines.entries()) {
    for (const word of PLAIN_WORDS) {
      if (maskAllowed(text, word).includes(word.word.toLowerCase())) {
        hits.push({ file, line: firstLine + index, word, source: text });
      }
    }
  }
  return hits;
}

function inScopeSpan(text: string, index: number): boolean {
  for (const match of text.matchAll(/(`+)(.+?)\1/g)) {
    const start = match.index;
    if (
      index >= start &&
      index < start + match[0].length &&
      (match[2] ?? '').includes(SCOPE_CALL)
    ) {
      return true;
    }
  }
  return false;
}

function onExitProseLine(text: string): boolean {
  return [...text.matchAll(/(?<![\w$])(?<!Effect\.)onExit(?![\w$])/gi)].some(
    (match) => !inScopeSpan(text, match.index),
  );
}

function closesFence(open: string, trimmed: string, marker: RegExpExecArray | null): boolean {
  return marker !== null && trimmed.startsWith(open) && (marker[2] ?? '').trim() === '';
}

function openFence(marker: RegExpExecArray, start: number): OpenFence {
  const language = (marker[2] ?? '').trim().split(/\s+/)[0] ?? '';
  return {
    marker: (marker[1] ?? '').slice(0, 3),
    language: language.toLowerCase(),
    start,
  };
}

function fenceHits(
  file: string,
  lines: readonly string[],
  firstLine: number,
  open: OpenFence,
  end: number,
): Hit[] {
  const body = lines.slice(open.start + 1, end);
  const bodyFirst = firstLine + open.start + 1;
  if (CODE_FENCE_LANGUAGES.includes(open.language)) {
    return onExitCodeHits(file, body.join('\n'), bodyFirst);
  }
  if (body.some((row) => row.includes(SCOPE_CALL))) {
    return [];
  }
  return body.flatMap((row, offset) =>
    onExitProseLine(row) ? [onExitHit(file, bodyFirst + offset, row)] : [],
  );
}

export function onExitProseHits(file: string, lines: readonly string[], firstLine: number): Hit[] {
  const hits: Hit[] = [];
  let fence: OpenFence | undefined;
  for (const [index, text] of lines.entries()) {
    const trimmed = text.trimStart();
    const marker = FENCE_MARKER.exec(trimmed);
    if (fence !== undefined) {
      if (closesFence(fence.marker, trimmed, marker)) {
        hits.push(...fenceHits(file, lines, firstLine, fence, index));
        fence = undefined;
      }
    } else if (marker !== null) {
      fence = openFence(marker, index);
    } else if (onExitProseLine(text)) {
      hits.push(onExitHit(file, firstLine + index, text));
    }
  }
  if (fence !== undefined) {
    hits.push(...fenceHits(file, lines, firstLine, fence, lines.length));
  }
  return hits;
}
