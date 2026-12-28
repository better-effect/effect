export type CodeTag = 'fact' | 'action';
export interface DocCode {
  readonly tag: CodeTag;
  readonly file: string;
  readonly key: string;
}
export type CodeLookup = (code: DocCode) => string | undefined;

const FIRST_SPAN: Readonly<RegExp> = Object.freeze(/`[^`]+`/u);
export const MARKERS_CODE_FILE = 'tracker.markers';

export function codeText(code: DocCode): string {
  return `<${code.tag}>${code.file}:${code.key}</${code.tag}>`;
}

export function docCodesOf(text: string): readonly DocCode[] {
  return [...text.matchAll(/<(fact|action)>([a-z0-9.-]+):([a-z0-9-]+)<\/\1>/gu)].map((match) => ({
    tag: match[1] === 'action' ? 'action' : 'fact',
    file: match[2] ?? '',
    key: match[3] ?? '',
  }));
}

export function resolveCodes(text: string, lookup: CodeLookup): string {
  let done = text;
  for (const code of docCodesOf(text)) {
    const value = lookup(code);
    if (value !== undefined) done = done.replace(codeText(code), () => value);
  }
  return done;
}

export function spanOf(entry: string): string | undefined {
  return FIRST_SPAN.exec(entry)?.[0];
}

export function markerLookup(texts: ReadonlyMap<string, string>): CodeLookup {
  return (code) =>
    code.tag === 'fact' && code.file === MARKERS_CODE_FILE
      ? spanOf(texts.get(code.key) ?? '')
      : undefined;
}
