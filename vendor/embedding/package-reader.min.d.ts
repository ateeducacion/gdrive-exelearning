import type { MessageKey } from '../../src/i18n';

export interface ZipReadLimits {
  maxEntries: number;
  maxUncompressedBytes: number;
  maxCompressedBytes: number;
}

export const DEFAULT_LIMITS: Readonly<ZipReadLimits>;
export const PREVIEW_SANDBOX: string;
export function looksLikeZip(buffer: ArrayBuffer): boolean;
export function normalizeEntryPath(name: string): string | null;
export type PackageEntries = ReadonlyMap<string, Uint8Array | Blob>;

export interface ZipReadResult {
  entries: PackageEntries;
  totalUncompressedBytes: number;
}

export type ZipReadErrorCode =
  | 'NOT_A_ZIP'
  | 'TOO_MANY_ENTRIES'
  | 'PACKAGE_TOO_LARGE'
  | 'UNSAFE_ENTRY'
  | 'CORRUPT';

export class ZipReadError extends Error {
  readonly code: ZipReadErrorCode;
  readonly key: MessageKey;
  readonly params?: Record<string, string | number>;
  constructor(code: ZipReadErrorCode, key: MessageKey, params?: Record<string, string | number>);
}
/** Prefer a Blob: stored audio and video are then parts of it, not copies. */
export function readPackage(archive: Blob | ArrayBuffer, limits?: ZipReadLimits): Promise<ZipReadResult>;

export interface PackageInput {
  entries: PackageEntries;
  indexEntry: string;
  filename: string;
  bytes: Blob | ArrayBuffer;
}

export function renderPackage(
  frame: HTMLIFrameElement,
  input: PackageInput,
  options: { child: string; root: string; teacher?: boolean; retryLabel?: string },
): () => void;
