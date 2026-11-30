/** One-line kind check that rethrows a non-ok outcome held in `resultName`: the failure, the defect or the abort reason. */
export function kindCheckThrow(resultName: string): string {
  const r = resultName;
  return `if (${r}.kind !== 'ok') throw ${r}.kind === 'failure' ? ${r}.error : ${r}.kind === 'defect' ? ${r}.defect : ${r}.reason;`;
}
