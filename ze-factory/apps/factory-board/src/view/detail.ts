export const detailLevels: readonly ['Overview', 'Advanced'] = Object.freeze([
  'Overview',
  'Advanced',
]);
export function detailOf(params: URLSearchParams): (typeof detailLevels)[number] | undefined {
  const value = params.get('detail');

  if (value === 'Detailed' || value === 'Advanced') return 'Advanced';
  return value === 'Overview' ? 'Overview' : undefined;
}
