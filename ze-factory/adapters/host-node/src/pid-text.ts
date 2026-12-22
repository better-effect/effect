export function pidOf(text: string | undefined): number | undefined {
  const pid = Number.parseInt(text?.trim() ?? '', 10);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
}
