/** Regular expression source of a path glob: `**` any segments, `*` inside one segment, `?` one character. */
export function globSource(glob: string): string {
  let out = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob.charAt(index);
    if (char === '*' && glob.charAt(index + 1) === '*') {
      const slash = glob.charAt(index + 2) === '/';
      out += slash ? '(?:.*/)?' : '.*';
      index += slash ? 2 : 1;
    } else if (char === '*') out += '[^/]*';
    else if (char === '?') out += '[^/]';
    else out += char.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
  }
  return out;
}

/** True when the path, or any suffix of it that starts at a segment boundary, matches one of the globs. */
export function matchesAnyGlob(path: string, globs: readonly string[]): boolean {
  const normal = path.replaceAll('\\', '/');
  const segments = normal.split('/');
  const patterns = globs.map((glob) => new RegExp(`^${globSource(glob)}$`));
  for (let start = 0; start < segments.length; start += 1) {
    const suffix = segments.slice(start).join('/');
    if (patterns.some((pattern) => pattern.test(suffix))) return true;
  }
  return false;
}
