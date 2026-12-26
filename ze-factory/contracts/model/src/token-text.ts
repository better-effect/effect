function afterColourCodeOrEscapedBreak(): string {
  return String.raw`(?<=\p{Cc}\[[0-9;]*m|\\[nrt])`;
}

function tokenStart(): string {
  return String.raw`(?:\b|${afterColourCodeOrEscapedBreak()})`;
}

function gitHubTokenStart(): string {
  return String.raw`(?:(?<!\p{L})|${afterColourCodeOrEscapedBreak()})gh[pousr]_`;
}

function splitBeforeMoreOfTheToken(): string {
  const startOfAnotherSecret = String.raw`[Bb]earer |(?:authorization|Authorization|AUTHORIZATION):|[Xx]-[A-Za-z-]{0,128}:|[A-Za-z0-9_.-]*(?:=|://)`;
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
  const signature = String.raw`(?=\p{Cc}*${part})${part}*(?:${split}(?!eyJ)${part}+)*`;
  const dot = String.raw`\p{Cc}*\.`;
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
  const quoted = new RegExp(
    String.raw`((?:${start}${secretName}=|["'](?:[A-Za-z][\w-]*(?:KEY|[Kk]ey)|[\w-]*(?:TOKEN|[Tt]oken|SECRET|[Ss]ecret|PASSWORD|[Pp]assword)|[Aa]uthorization)\\?["'] *: *)\\?(["']))(?:(?<!\\["'])(?:\\[\s\S]|(?!\2)[^\\])+|(?<=\\["'])(?:\\\\(?:\\[\s\S]|[^\\])|\\(?!\\|\2)|(?!\2)[^\\])+)`,
    'gu',
  );
  const header = new RegExp(
    String.raw`(authorization: *(?:[a-z]+ +)?|(?<!://)${start}x-[a-z-]{0,128}(?:key|token|secret): *)[^\s"'\\]+`,
    'giu',
  );
  const named = new RegExp(
    String.raw`([Bb]earer +(?=\S{16})|${start}${secretName}=(?!\$\())[^\s"'\\]+`,
    'gu',
  );
  const inLink = /(:\/\/[^\s/:@]*:)[^\s/"]+(?=@)/gu;
  const keepName = (_whole: string, name: string): string => `${name}${mask}`;
  return withoutTokenShapes(text, mask)
    .replaceAll(quoted, keepName)
    .replaceAll(inLink, keepName)
    .replaceAll(header, keepName)
    .replaceAll(named, keepName);
}
