function afterColourCodeOrEscapedBreak(): string {
  return String.raw`(?<=\p{Cc}\[[0-9;]*m|\\[nrt])`;
}

function gitHubTokenStart(): string {
  return String.raw`(?:(?<!\p{L})|${afterColourCodeOrEscapedBreak()})gh[pousr]_`;
}

export function withoutTokens(text: string, mask: string): string {
  const start = String.raw`(?:\b|${afterColourCodeOrEscapedBreak()})`;
  const longestJwtHeaderThatStaysFastOnHostileText = '4096';
  const tokens = new RegExp(
    [
      String.raw`${start}ghs_[A-Za-z0-9]+_eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`,
      String.raw`${gitHubTokenStart()}[A-Za-z0-9_.-]{20,}`,
      String.raw`github_pat_[A-Za-z0-9_]{20,}`,
      String.raw`${start}(?:sk|xai)-[A-Za-z0-9_-]{20,}`,
      String.raw`${start}AKIA[A-Z0-9]{16}\b`,
      String.raw`${start}eyJ[A-Za-z0-9_-]{8,${longestJwtHeaderThatStaysFastOnHostileText}}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+`,
    ].join('|'),
    'gu',
  );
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
  return text
    .replaceAll(tokens, () => mask)
    .replaceAll(quoted, keepName)
    .replaceAll(inLink, keepName)
    .replaceAll(header, keepName)
    .replaceAll(named, keepName);
}

export function withoutSplitGitHubTokens(text: string, mask: string): string {
  const part = '[A-Za-z0-9_.-]';
  const startOfAnotherSecret = String.raw`[Bb]earer |(?:authorization|Authorization|AUTHORIZATION):|[Xx]-[A-Za-z-]{0,128}:|${part}*(?:=|://)`;
  const splitToken = new RegExp(
    String.raw`${gitHubTokenStart()}(?=(?:\p{Cc}*${part}){20})${part}*(?:\p{Cc}+(?!${startOfAnotherSecret})${part}+)*`,
    'gu',
  );
  return text.replaceAll(splitToken, () => mask);
}
