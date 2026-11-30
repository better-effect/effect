/** One-line kind check that rethrows a non-ok outcome held in `resultName`: the abort reason, or the failure or defect error. */
export function kindCheckThrow(resultName: string): string {
  return `if (${resultName}.kind !== 'ok') throw ${resultName}.kind === 'aborted' ? ${resultName}.reason : ${resultName}.error;`;
}
