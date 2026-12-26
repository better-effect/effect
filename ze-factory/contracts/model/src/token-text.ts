export function withoutTokens(text: string, mask: string): string {
  const tokens =
    /\bghs_[A-Za-z0-9]+_eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|gh[a-z]_[A-Za-z0-9_.-]{20,}|github_pat_[A-Za-z0-9_]{20,}|\b(?:sk|xai)-[A-Za-z0-9_-]{20,}|\bAKIA[A-Z0-9]{16}\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/gu;
  const quoted =
    /((?:\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)=|["'](?:[A-Za-z][\w-]*(?:KEY|[Kk]ey)|[\w-]*(?:TOKEN|[Tt]oken|SECRET|[Ss]ecret|PASSWORD|[Pp]assword)|[Aa]uthorization)\\?["'] *: *)\\?(["']))(?:(?<!\\["'])(?:\\.|(?!\2)[^\\\n])+|(?<=\\["'])(?:\\\\(?:\\.|[^\\\n])|\\(?!\\|\2)|(?!\2)[^\\\n])+)/gu;
  const named =
    /([Aa]uthorization: *(?:[A-Za-z]+ +)?|[Bb]earer +(?=\S{16})|\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)=|(?<!:\/\/)\b[Xx]-[A-Za-z-]*(?:[Kk]ey|[Tt]oken|[Ss]ecret): *)[^\s"'\\]+/gu;
  const inLink = /(:\/\/[^\s/:@]*:(?=[^\s/@]+@))[^\s"'@\\]+/gu;
  const keepName = (_whole: string, name: string): string => `${name}${mask}`;
  return text
    .replaceAll(tokens, () => mask)
    .replaceAll(quoted, keepName)
    .replaceAll(inLink, keepName)
    .replaceAll(named, keepName);
}
