import {
  DEFAULT_LIMITS,
  readPackage,
} from '../../vendor/embedding/package-reader.min.js';
import { requireGoogleApiKey } from '../config';
import { downloadPublicFile, getPublicFileMetadata } from '../drive/drive-api';
import {
  describePublicViewError,
  parsePublicViewParams,
} from '../drive/public-link';
import { mountPackage } from '../elpx/mount-package';
import { validatePackage } from '../elpx/package-validator';
import { t } from '../i18n';
import { requiredElement, setEditorTitle } from '../ui/editor-shell';
import { StatusView } from '../ui/status';
import { renderErrorCard, renderPublicViewerPage } from '../ui/viewer-shell';

/**
 * `/view?fileId=…[&resourceKey=…]`: the students-facing, no-login viewer.
 * Downloads a publicly shared `.elpx` with the API key alone and renders it
 * through the same isolated reader as the Drive preview.
 */
export async function renderPublicView(root: HTMLElement): Promise<void> {
  const { fileId, resourceKey } = parsePublicViewParams(
    new URLSearchParams(window.location.search),
  );
  renderPublicViewerPage(root, t('status.fetchingPublic'));
  const status = new StatusView(requiredElement(root, '#status'));
  const host = requiredElement(root, '#viewer-host');

  try {
    const apiKey = requireGoogleApiKey();
    const metadata = await getPublicFileMetadata({
      apiKey,
      fileId,
      resourceKey,
    });
    setEditorTitle(root, metadata.name);
    if (metadata.capabilities?.canDownload === false) {
      throw new Error(t('viewer.downloadForbidden', { name: metadata.name }));
    }

    const size = Number(metadata.size);
    const max = DEFAULT_LIMITS.maxCompressedBytes;
    if (size > max) {
      throw new Error(t('error.packageTooLarge', { size, max }));
    }

    status.set(t('status.downloading'));
    const bytes = await downloadPublicFile({ apiKey, fileId, resourceKey });

    status.set(t('status.readingPackage'));
    const { entries } = await readPackage(bytes);
    const validation = validatePackage(entries, metadata.name);
    if (!validation.valid) {
      throw new Error(validation.error ?? t('viewer.packageUnreadable'));
    }

    const mounted = mountPackage(host, {
      entries,
      bytes,
      indexEntry: validation.shape.indexEntry ?? 'index.html',
      filename: metadata.name,
    });
    window.addEventListener('beforeunload', mounted.teardown);
    status.set(t('status.loaded'), 'success');
  } catch (error) {
    const message = describePublicViewError(error);
    renderErrorCard(host, message);
    status.set(message, 'error');
  }
}
