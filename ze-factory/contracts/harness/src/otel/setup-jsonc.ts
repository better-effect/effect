function stringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text[index] !== '"') index += text[index] === '\\' ? 2 : 1;
  return Math.min(index + 1, text.length);
}

function lineEnd(text: string, start: number): number {
  const end = text.indexOf('\n', start);
  return end === -1 ? text.length : end;
}

function blockEnd(text: string, start: number): number {
  const end = text.indexOf('*/', start + 2);
  return end === -1 ? text.length : end + 2;
}

function closesAhead(text: string, start: number): boolean {
  let index = start + 1;
  while (index < text.length) {
    const char = text.charAt(index);
    const next = text[index + 1];
    if (char === '/' && next === '/') index = lineEnd(text, index);
    else if (char === '/' && next === '*') index = blockEnd(text, index);
    else if (/\s/u.test(char)) index += 1;
    else return char === '}' || char === ']';
  }
  return false;
}

export function withoutJsoncExtras(text: string): string {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    const next = text[index + 1];
    if (char === '"') {
      const end = stringEnd(text, index);
      out += text.slice(index, end);
      index = end;
    } else if (char === '/' && next === '/') {
      index = lineEnd(text, index);
    } else if (char === '/' && next === '*') {
      index = blockEnd(text, index);
    } else if (char === ',' && closesAhead(text, index)) {
      index += 1;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}
