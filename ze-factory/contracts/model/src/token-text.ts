function afterColourCodeOrEscapedBreak(): string {
  return String.raw`(?<=\p{Cc}\[[0-9;]*m|\\[nrt])`;
}

function tokenStart(): string {
  return String.raw`(?:\b|${afterColourCodeOrEscapedBreak()})`;
}

function gitHubTokenStart(): string {
  return String.raw`(?:(?<!\p{L})|${afterColourCodeOrEscapedBreak()})gh[pousr]_`;
}

function anyCase(word: string): string {
  return word.replaceAll(/[a-z]/gu, (letter) => `[${letter}${letter.toUpperCase()}]`);
}

function headerNotInAuthority(name: string): string {
  const startOfAuthority = String.raw`://(?:[^\s/?#"'@]{0,256}@)?[A-Za-z0-9.-]{0,256}`;
  return `(?=${name}:)(?<!${startOfAuthority})${name}:`;
}

function secretHeaderName(): string {
  const suffix = `(?:${anyCase('key')}|${anyCase('token')}|${anyCase('secret')})`;
  const xName = `${tokenStart()}${anyCase('x')}-[A-Za-z-]{0,128}${suffix}`;
  return headerNotInAuthority(`(?:${anyCase('authorization')}|${xName})`);
}

function headerBlank(): string {
  return String.raw`(?:[ \t]|\\+t)`;
}

function authorizationScheme(): string {
  const schemes = ['basic', 'bearer', 'token', 'digest', 'apikey', 'oauth', 'negotiate', 'ntlm'];
  return `(?:${schemes.map(anyCase).join('|')})${headerBlank()}+`;
}

function headerBeforeCredential(): string {
  return `${secretHeaderName()}${headerBlank()}*(?:${authorizationScheme()})?`;
}

function splitBeforeMoreOfTheToken(): string {
  const startOfAnotherSecret = String.raw`${anyCase('bearer')}${headerBlank()}|${secretHeaderName()}|[A-Za-z0-9_.-]*(?:=|://)`;
  return String.raw`\p{Cc}+(?!${startOfAnotherSecret})`;
}

function openEndedToken(prefix: string, part: string): string {
  const split = splitBeforeMoreOfTheToken();
  return String.raw`${prefix}(?=(?:\p{Cc}*${part}){20})${part}*(?:${split}${part}+)*`;
}

function jwt(): string {
  const part = '[A-Za-z0-9_-]';
  const split = splitBeforeMoreOfTheToken();
  const atLeastEight = String.raw`(?=(?:\p{Cc}*${part}){8})`;
  const longestHeaderLineThatStaysFastOnHostileText = '4096';
  const mostHeaderSplitsThatStayFastOnHostileText = '16';
  const header = `eyJ${atLeastEight}${part}{0,${longestHeaderLineThatStaysFastOnHostileText}}(?:${split}${part}{1,${longestHeaderLineThatStaysFastOnHostileText}}){0,${mostHeaderSplitsThatStayFastOnHostileText}}`;
  const payload = `${atLeastEight}${part}*(?:${split}${part}+)*`;
  const dot = String.raw`\p{Cc}*\.`;
  const completeJwt = String.raw`${header}${dot}${payload}${dot}\p{Cc}*${part}`;
  const signature = String.raw`(?=\p{Cc}*${part})${part}*(?:${split}(?!${completeJwt})${part}+)*`;
  return `${tokenStart()}${header}${dot}${payload}${dot}${signature}`;
}

function tokenShapes(): readonly string[] {
  return [
    openEndedToken(gitHubTokenStart(), '[A-Za-z0-9_.-]'),
    openEndedToken('github_pat_', '[A-Za-z0-9_]'),
    openEndedToken(`${tokenStart()}(?:sk|xai)-`, '[A-Za-z0-9_-]'),
    String.raw`${tokenStart()}AKIA[A-Z0-9]{16}\b`,
    jwt(),
  ];
}

function withoutTokenShapes(text: string, mask: string): string {
  const found = tokenShapes()
    .flatMap((shape) =>
      Array.from(text.matchAll(new RegExp(shape, 'gu')), (match) => ({
        from: match.index,
        to: match.index + match[0].length,
      })),
    )
    .toSorted((left, right) => left.from - right.from);
  let kept = '';
  let maskedTo = 0;
  for (const { from, to } of found) {
    if (from >= maskedTo) kept += `${text.slice(maskedTo, from)}${mask}`;
    maskedTo = Math.max(maskedTo, to);
  }
  return `${kept}${text.slice(maskedTo)}`;
}

function secretFieldName(): string {
  return String.raw`(?:[A-Za-z][\w-]*(?:KEY|[Kk]ey)|[\w-]*(?:TOKEN|[Tt]oken|SECRET|[Ss]ecret|PASSWORD|[Pp]assword)|[Aa]uthorization)`;
}

function jsonBlank(): string {
  return String.raw`(?:[ \t\n\r]|\\+[nrt])*`;
}

function nestingStep(char: string): number {
  if (char === '{' || char === '[') return 1;
  return char === '}' || char === ']' ? -1 : 0;
}

function endOfNesting(text: string, from: number, escapes: number): number {
  let depth = 0;
  let inString = false;
  let backslashes = 0;
  for (let at = from; at < text.length; at += 1) {
    const char = text.charAt(at);
    if (char === '"' && backslashes % (2 * escapes + 2) === escapes) inString = !inString;
    else if (!inString) depth += nestingStep(char);
    if (depth === 0) return at + 1;
    backslashes = char === '\\' ? backslashes + 1 : 0;
  }
  return text.length;
}

function endOfNonString(text: string, from: number, escapes: number): number {
  const number = /[-\d][\d.eE+-]*/uy;
  number.lastIndex = from;
  return number.test(text) ? number.lastIndex : endOfNesting(text, from, escapes);
}

function withoutNonStringFields(text: string, mask: string): string {
  const field = new RegExp(
    String.raw`"${secretFieldName()}(\\*)"${jsonBlank()}:${jsonBlank()}(?=[-\d[{])`,
    'gu',
  );
  let kept = '';
  let maskedTo = 0;
  for (const match of text.matchAll(field)) {
    if (match.index >= maskedTo) {
      const from = match.index + match[0].length;
      const escapes = match[1] ?? '';
      kept += `${text.slice(maskedTo, from)}${escapes}"${mask}${escapes}"`;
      maskedTo = endOfNonString(text, from, escapes.length);
    }
  }
  return `${kept}${text.slice(maskedTo)}`;
}

export function withoutTokens(text: string, mask: string): string {
  const start = tokenStart();
  const secretName = String.raw`(?:[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)|TOKEN|SECRET|PASSWORD)`;
  const inCredential = String.raw`[^\s"'\\]`;
  const quoted = new RegExp(
    String.raw`((?:${start}${secretName}=|["']${secretFieldName()}\\?["']${jsonBlank()}:${jsonBlank()}|${headerBeforeCredential()})\\?(["']))(?:(?<!\\["'])(?:\\[\s\S]|(?!\2)[^\\])+|(?<=\\["'])(?:\\\\(?:\\[\s\S]|[^\\])|\\(?!\\|\2)|(?!\2)[^\\])+)`,
    'gu',
  );
  const unknownScheme = new RegExp(
    String.raw`(${headerNotInAuthority(anyCase('authorization'))}${headerBlank()}*)(?!${authorizationScheme()})[^\s"'\\]+${headerBlank()}+[^\s"'\\]{16,}`,
    'gu',
  );
  const header = new RegExp(String.raw`(${headerBeforeCredential()})[^\s"'\\]+`, 'gu');
  const named = new RegExp(String.raw`(${start}${secretName}=(?!\$\())${inCredential}+`, 'gu');
  const longOrWithADigit = `(?=${inCredential}{16}|(?=${inCredential}{6})${inCredential}{0,15}[0-9])`;
  const bearer = new RegExp(
    String.raw`(${anyCase('bearer')}${headerBlank()}+${longOrWithADigit})${inCredential}*[^\s"'\\,.;:!?)\]}>]`,
    'gu',
  );
  const inLink = /(:\/\/[^\s/:@?#]*:)[^\s/"?#]+(?=@)/gu;
  const keepName = (_whole: string, name: string): string => `${name}${mask}`;
  return withoutTokenShapes(withoutNonStringFields(text, mask), mask)
    .replaceAll(quoted, keepName)
    .replaceAll(inLink, keepName)
    .replaceAll(unknownScheme, keepName)
    .replaceAll(header, keepName)
    .replaceAll(bearer, keepName)
    .replaceAll(named, keepName);
}
