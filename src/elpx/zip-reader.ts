/**
 * Reads an `.elpx` (ZIP) archive in the browser using fflate. The output is
 * keyed by normalized entry path; binary entries stay as `Uint8Array` until the
 * viewer needs a resource.
 *
 * Limits are enforced on the number of entries and on the total decompressed
 * size to prevent ZIP bombs.
 */

import { unzipSync } from 'fflate';
import type { MessageKey } from '../i18n';
import { normalizeEntryPath } from './paths';

export interface ZipReadLimits {
  maxEntries: number;
  maxUncompressedBytes: number;
  maxCompressedBytes: number;
}

export const DEFAULT_LIMITS: ZipReadLimits = {
  maxEntries: 5000,
  maxUncompressedBytes: 500 * 1024 * 1024,
  maxCompressedBytes: 250 * 1024 * 1024,
};

export interface ZipReadResult {
  entries: Map<string, Uint8Array>;
  totalUncompressedBytes: number;
}

export type ZipReadErrorCode =
  | 'NOT_A_ZIP'
  | 'TOO_MANY_ENTRIES'
  | 'PACKAGE_TOO_LARGE'
  | 'UNSAFE_ENTRY'
  | 'CORRUPT';

export class ZipReadError extends Error {
  constructor(
    readonly code: ZipReadErrorCode,
    readonly key: MessageKey,
    readonly params?: Record<string, string | number>,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'ZipReadError';
  }
}

const ZIP_LOCAL_SIGNATURE = 0x04034b50;

/**
 * Cheap sanity check on the file header before handing the buffer to fflate.
 * Empty `.elpx` files and accidental text uploads (e.g. `.html` renamed) fail
 * here with a clear error instead of hitting the inflate path.
 */
export function looksLikeZip(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) {
    return false;
  }
  const view = new DataView(buffer);
  return view.getUint32(0, true) === ZIP_LOCAL_SIGNATURE;
}

/**
 * Decompresses an `.elpx` archive into a map of normalised entry paths to
 * their bytes. Throws {@link ZipReadError} with a typed `code` for any
 * limit violation (size, entry count, traversal) or corruption — the
 * caller surfaces those as user-facing errors.
 */
export async function readPackage(
  buffer: ArrayBuffer,
  limits: ZipReadLimits = DEFAULT_LIMITS,
): Promise<ZipReadResult> {
  if (buffer.byteLength > limits.maxCompressedBytes) {
    throw new ZipReadError('PACKAGE_TOO_LARGE', 'error.packageTooLarge', {
      size: buffer.byteLength,
      max: limits.maxCompressedBytes,
    });
  }
  if (!looksLikeZip(buffer)) {
    throw new ZipReadError('NOT_A_ZIP', 'error.notZip');
  }

  const bytes = new Uint8Array(buffer);
  // Yield to the event loop once before the synchronous decode so the loading
  // spinner stays painted while we work. fflate's async path requires workers
  // spawned from blob: URLs, which would trip stricter CSPs; synchronous
  // decompression is acceptable at the sizes we accept.
  await new Promise(resolve => setTimeout(resolve, 0));
  function checkSize(size: number) {
    if (size > limits.maxUncompressedBytes) {
      throw new ZipReadError(
        'PACKAGE_TOO_LARGE',
        'error.decompressedTooLarge',
        {
          size,
          max: limits.maxUncompressedBytes,
        },
      );
    }
  }

  let decoded: Record<string, Uint8Array>;
  const paths = new Map<string, string>();
  let declared = 0;
  try {
    decoded = unzipSync(bytes, {
      filter({ name, originalSize }) {
        if (name.endsWith('/')) return false;
        if (paths.size >= limits.maxEntries) {
          throw new ZipReadError('TOO_MANY_ENTRIES', 'error.tooManyEntries', {
            max: limits.maxEntries,
          });
        }
        const path = normalizeEntryPath(name);
        if (!path || path === '__proto__' || paths.has(path)) {
          throw new ZipReadError('UNSAFE_ENTRY', 'error.unsafeEntry', { name });
        }
        paths.set(path, name);
        // Reject oversized entries before fflate allocates their output buffers.
        declared += originalSize;
        checkSize(declared);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ZipReadError) throw error;
    throw new ZipReadError('CORRUPT', 'error.zipDecode', undefined, {
      cause: error,
    });
  }

  const entries = new Map<string, Uint8Array>();
  let totalUncompressed = 0;
  for (const [path, name] of paths) {
    const data = decoded[name];
    totalUncompressed += data.byteLength;
    checkSize(totalUncompressed);
    entries.set(path, data);
  }

  return { entries, totalUncompressedBytes: totalUncompressed };
}
