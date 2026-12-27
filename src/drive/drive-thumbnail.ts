import { readPackage } from '../../vendor/embedding/package-reader.min.js';
import { ELPX_MIME_TYPE } from '../config';
import { updateFileMetadata } from './drive-api';

const SCREENSHOT_PATH = 'screenshot.png';

/**
 * Best-effort: lift the editor-generated `screenshot.png` from the freshly
 * saved `.elpx` and push it to Drive as `contentHints.thumbnail`, plus
 * re-tag the file with our custom MIME so Drive shows our thumbnail
 * instead of a generic zip listing.
 *
 * Failure is non-fatal: the save itself already succeeded by the time this
 * runs, and a missing thumbnail is a strictly cosmetic regression.
 */
export async function publishElpxThumbnail(options: {
  token: string;
  fileId: string;
  resourceKey?: string;
  bytes: ArrayBuffer;
}): Promise<void> {
  try {
    const { entries } = await readPackage(
      options.bytes,
      undefined,
      SCREENSHOT_PATH,
    );
    const entry = entries.get(SCREENSHOT_PATH);
    await updateFileMetadata({
      token: options.token,
      fileId: options.fileId,
      resourceKey: options.resourceKey,
      mimeType: ELPX_MIME_TYPE,
      thumbnail:
        entry instanceof Uint8Array
          ? { bytes: entry, mimeType: 'image/png' }
          : undefined,
    });
  } catch (error) {
    console.warn(
      '[gdrive-exelearning] Failed to publish Drive thumbnail:',
      error,
    );
  }
}
