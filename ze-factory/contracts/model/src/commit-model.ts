const MODEL_TRAILER: Readonly<RegExp> = Object.freeze(/^(?:Agent-)?Model:[ \t]*(\S+)[ \t]*\r?$/imu);

export function modelOfMessage(message: string): string | undefined {
  const named = MODEL_TRAILER.exec(message)?.[1];
  if (named !== undefined) return named.toLowerCase();
  const coAuthorLine = String.raw`^Co-Authored-By:[ \t]*([^<\r\n]+?)[ \t]*(?:<[^>\r\n]*>)?[ \t]*\r?$`;
  const authors = [...message.matchAll(new RegExp(coAuthorLine, 'gimu'))].flatMap((found) =>
    found[1] === undefined ? [] : [found[1]],
  );
  const last = authors.at(-1);
  return last === undefined ? undefined : last.trim().toLowerCase().replaceAll(/\s+/gu, '-');
}
