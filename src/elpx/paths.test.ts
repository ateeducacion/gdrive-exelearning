import { describe, expect, it } from 'vitest';
import { normalizeEntryPath } from '../../vendor/embedding/package-reader.min.js';

describe('normalizeEntryPath', () => {
  it('strips leading slashes and collapses `.` segments', () => {
    expect(normalizeEntryPath('/foo/./bar.html')).toBe('foo/bar.html');
  });

  it('resolves `..` when it can cancel a previous segment', () => {
    expect(normalizeEntryPath('html/sub/../page.html')).toBe('html/page.html');
  });

  it('rejects paths that escape the root', () => {
    expect(normalizeEntryPath('../etc/passwd')).toBeNull();
  });

  it('rejects empty paths and NUL bytes', () => {
    expect(normalizeEntryPath('')).toBeNull();
    expect(normalizeEntryPath('foo\0bar')).toBeNull();
  });

  it('treats backslashes as path separators (Windows ZIPs)', () => {
    expect(normalizeEntryPath('html\\page.html')).toBe('html/page.html');
  });
});
