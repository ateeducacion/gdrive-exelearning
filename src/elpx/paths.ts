/**
 * Returns a canonical, slash-separated path with no `.`/`..` segments and no
 * leading slash, or null if the input is not safe (path traversal, NUL byte,
 * empty after stripping).
 */
export function normalizeEntryPath(input: string): string | null {
  if (input.length === 0 || input.includes('\0')) {
    return null;
  }
  const replaced = input.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = replaced.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  if (stack.length === 0) {
    return null;
  }
  return stack.join('/');
}
