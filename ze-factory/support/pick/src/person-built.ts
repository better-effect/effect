export const PERSON_BUILT_LABEL = 'kind:person-built';

export function heldByPerson(labels: readonly string[], authorState: boolean): boolean {
  return authorState && labels.includes(PERSON_BUILT_LABEL);
}
