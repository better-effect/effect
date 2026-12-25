export function commonFolder(folders: readonly string[]): string {
  const [first = [], ...others] = folders.map((folder) => folder.split('/'));
  const differs = first.findIndex((part, index) => others.some((other) => other[index] !== part));
  const common = first.slice(0, differs === -1 ? first.length : differs).join('/');
  return common === '' ? '/' : common;
}
