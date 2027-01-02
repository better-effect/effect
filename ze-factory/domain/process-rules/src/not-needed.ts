const NOT_NEEDED: Readonly<RegExp> = Object.freeze(
  /^(?:#+\s*)?(?:(?:plan )?conclusion:?\s*)?(?:this issue is )?not needed\b/imu,
);
const TARGET: Readonly<RegExp> = Object.freeze(/(?:^|\s)issue=#?(\d+)\b/u);

export function concludesNotNeeded(text: string): boolean {
  return NOT_NEEDED.test(text);
}

export function isMarkerOf(body: string, issue: number): boolean {
  const target = TARGET.exec(body.split('\n', 3).join('\n'))?.[1];
  return target === undefined || Number(target) === issue;
}
