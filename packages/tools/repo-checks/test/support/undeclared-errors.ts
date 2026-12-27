const OP_WITHOUT_ERRORS = /\bop\((?:\\?'[^']*')?\)\(\s*async \(\{[^}]*\bfail\b[^}]*\}\)/gu;

export function undeclaredErrorSnippets(file: string, text: string): readonly string[] {
  return text
    .split('\n')
    .flatMap((line, index) =>
      Array.from(
        line.matchAll(OP_WITHOUT_ERRORS),
        ([snippet]) =>
          `${file}:${String(index + 1)}: ${snippet} takes fail and declares no error, so fail(…) does not compile. Write op<{ errors: E }>(…)`,
      ),
    );
}
