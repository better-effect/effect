export type StrictTypeCheckedRule = readonly [
  id: string,
  what: string,
  how: string,
  ...options: unknown[],
];
