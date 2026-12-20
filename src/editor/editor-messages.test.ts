import { describe, expect, it } from 'vitest';
import { normalizeBytes } from '../../vendor/embedding/EmbeddingClient.js';

describe('editor save bytes', () => {
  it('keeps the original buffer and respects view offsets', () => {
    const bytes = new Uint8Array([0, 1, 2]);
    expect(normalizeBytes(bytes.buffer)).toBe(bytes.buffer);
    expect(new Uint8Array(normalizeBytes(bytes.subarray(1)))).toEqual(
      new Uint8Array([1, 2]),
    );
  });

  it('rejects missing and empty output before it can replace a Drive file', () => {
    for (const value of [undefined, '', new ArrayBuffer(0), new Uint8Array()]) {
      expect(() => normalizeBytes(value)).toThrow();
    }
  });
});
