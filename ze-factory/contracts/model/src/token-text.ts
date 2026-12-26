export function withoutTokens(text: string, mask: string): string {
  const boundaryOrAfterColourCodeOrEscapedBreak = String.raw`(?:\b|(?<=\p{Cc}\[[0-9;]*m|\\[nrt]))`;
  const start = boundaryOrAfterColourCodeOrEscapedBreak;
  const longestJwtHeaderThatStaysFastOnHostileText = '4096';
  const tokens = new RegExp(
    [
      String.raw`${start}ghs_[A-Za-z0-9]+_eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`,
      String.raw`gh[pousr]_[A-Za-z0-9_.-]{20,}`,
      String.raw`github_pat_[A-Za-z0-9_]{20,}`,
      String.raw`${start}(?:sk|xai)-[A-Za-z0-9_-]{20,}`,
      String.raw`${start}AKIA[A-Z0-9]{16}\b`,
      String.raw`${start}eyJ[A-Za-z0-9_-]{8,${longestJwtHeaderThatStaysFastOnHostileText}}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+`,
    ].join('|'),
    'gu',
  );
  const quoted = new RegExp(
    String.raw`((?:${start}[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)=|["'](?:[A-Za-z][\w-]*(?:KEY|[Kk]ey)|[\w-]*(?:TOKEN|[Tt]oken|SECRET|[Ss]ecret|PASSWORD|[Pp]assword)|[Aa]uthorization)\\?["'] *: *)\\?(["']))(?:(?<!\\["'])(?:\\[\s\S]|(?!\2)[^\\])+|(?<=\\["'])(?:\\\\(?:\\[\s\S]|[^\\])|\\(?!\\|\2)|(?!\2)[^\\])+)`,
    'gu',
  );
  const header = new RegExp(
    String.raw`(authorization: *(?:[a-z]+ +)?|(?<!://)${start}x-[a-z-]{0,128}(?:key|token|secret): *)[^\s"'\\]+`,
    'giu',
  );
  const named = new RegExp(
    String.raw`([Bb]earer +(?=\S{16})|${start}[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)=)[^\s"'\\]+`,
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
