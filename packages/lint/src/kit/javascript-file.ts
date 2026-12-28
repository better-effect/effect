const JAVASCRIPT_EXTENSION = Object.freeze(/\.(?:[cm]?js|jsx)$/);

export function isJavaScriptFile(filename: string): boolean {
  return JAVASCRIPT_EXTENSION.test(filename);
}
