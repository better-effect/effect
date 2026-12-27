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

function secretHeaderName(): string {
  const suffix = `(?:${anyCase('key')}|${anyCase('token')}|${anyCase('secret')})`;
  const xName = `(?<!://)${tokenStart()}${anyCase('x')}-[A-Za-z-]{0,128}${suffix}`;
  return `(?:${anyCase('authorization')}|${xName}):`;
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
  const startOfAnotherSecret = String.raw`[Bb]earer |${secretHeaderName()}|[A-Za-z0-9_.-]*(?:=|://)`;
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
  const signature = String.raw`(?=\p{Cc}*${part})${part}*(?:${split}(?!${header}${dot})${part}+)*`;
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

export function withoutTokens(text: string, mask: string): string {
  const start = tokenStart();
  const secretName = String.raw`(?:[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)|TOKEN|SECRET|PASSWORD)`;
  const jsonBlank = String.raw`(?:[ \t\n\r]|\\+[nrt])*`;
  const quoted = new RegExp(
    String.raw`((?:${start}${secretName}=|["'](?:[A-Za-z][\w-]*(?:KEY|[Kk]ey)|[\w-]*(?:TOKEN|[Tt]oken|SECRET|[Ss]ecret|PASSWORD|[Pp]assword)|[Aa]uthorization)\\?["']${jsonBlank}:${jsonBlank}|${headerBeforeCredential()})\\?(["']))(?:(?<!\\["'])(?:\\[\s\S]|(?!\2)[^\\])+|(?<=\\["'])(?:\\\\(?:\\[\s\S]|[^\\])|\\(?!\\|\2)|(?!\2)[^\\])+)`,
    'gu',
  );
  const unknownScheme = new RegExp(
    String.raw`(${anyCase('authorization')}:${headerBlank()}*)(?!${authorizationScheme()})[^\s"'\\]+${headerBlank()}+[^\s"'\\]{16,}`,
    'gu',
  );
  const header = new RegExp(String.raw`(${headerBeforeCredential()})[^\s"'\\]+`, 'gu');
  const named = new RegExp(
    String.raw`([Bb]earer +(?=\S{16})|${start}${secretName}=(?!\$\())[^\s"'\\]+`,
    'gu',
  );
  const inLink = /(:\/\/[^\s/:@]*:)[^\s/"]+(?=@)/gu;
  const keepName = (_whole: string, name: string): string => `${name}${mask}`;
  return withoutTokenShapes(text, mask)
    .replaceAll(quoted, keepName)
    .replaceAll(inLink, keepName)
    .replaceAll(unknownScheme, keepName)
    .replaceAll(header, keepName)
    .replaceAll(named, keepName);
}
