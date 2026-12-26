import {
  type PackageEntries,
  readPackage,
  ZipReadError,
} from '../../vendor/embedding/package-reader.min.js';
import { requestAccessToken } from '../auth/google-token-client';
import { fetchEditableDriveFile } from '../drive/drive-download';
import { type MountedPackage, mountPackage } from '../elpx/mount-package';
import { validatePackage } from '../elpx/package-validator';
import { t } from '../i18n';
import {
  closeEditor,
  requiredElement,
  setEditorTitle,
} from '../ui/editor-shell';
import { enableShareButton } from '../ui/share-link';
import { formatError, StatusView } from '../ui/status';
import {
  renderErrorCard,
  renderLegacyCard,
  renderViewerPage,
} from '../ui/viewer-shell';
import { renderEditorMode } from './open-editor';
import { setOpenMode } from './open-url';

export interface ViewerModeContext {
  fileId: string;
  resourceKey?: string;
}

export async function renderViewerMode(
  root: HTMLElement,
  ctx: ViewerModeContext,
): Promise<void> {
  renderViewerPage(root, t('status.connecting'));
  const status = new StatusView(requiredElement(root, '#status'));
  const authButton = requiredElement(
    root,
    '#authorize-open',
  ) as HTMLButtonElement;
  const editButton = requiredElement(root, '#edit-file') as HTMLButtonElement;
  const shareButton = requiredElement(root, '#share-link') as HTMLButtonElement;
  const closeButton = requiredElement(
    root,
    '#back-to-drive',
  ) as HTMLButtonElement;
  const host = requiredElement(root, '#viewer-host');

  let mounted: MountedPackage | null = null;
  let transitionToEditor: (() => Promise<void>) | null = null;

  editButton.disabled = true;

  closeButton.addEventListener('click', () => closeEditor());

  editButton.addEventListener('click', () => {
    if (!transitionToEditor) {
      return;
    }
    editButton.disabled = true;
    void transitionToEditor().catch((error: unknown) => {
      editButton.disabled = false;
      status.set(formatError(error), 'error');
    });
  });

  authButton.addEventListener('click', () => {
    authButton.disabled = true;
    void openInViewer('consent').catch((error: unknown) => {
      authButton.disabled = false;
      status.set(formatError(error), 'error');
    });
  });

  void attemptSilentOpen();

  async function attemptSilentOpen(): Promise<void> {
    authButton.disabled = true;
    try {
      await openInViewer('none');
    } catch (error) {
      if (authButton.hidden) {
        status.set(formatError(error), 'error');
        return;
      }
      authButton.disabled = false;
      status.set(t('status.clickAuthorizePreview'));
    }
  }

  async function openInViewer(prompt: 'none' | 'consent'): Promise<void> {
    status.set(t('status.requestingAuth'));
    const token = await requestAccessToken({
      prompt,
      interactive: prompt === 'consent',
    });
    authButton.hidden = true;

    status.set(t('status.fetchingMetadata'));
    const { metadata, bytes } = await fetchEditableDriveFile({
      token,
      fileId: ctx.fileId,
      resourceKey: ctx.resourceKey,
    });
    setEditorTitle(root, metadata.name);

    const isLegacyElp = metadata.name.toLowerCase().endsWith('.elp');
    const canEdit = isLegacyElp
      ? true
      : metadata.capabilities?.canEdit !== false;
    editButton.disabled = !canEdit;
    if (!canEdit) {
      editButton.title = t('toolbar.cannotEdit');
    }
    if (!isLegacyElp && metadata.capabilities?.canShare !== false) {
      enableShareButton(shareButton, {
        token,
        fileId: ctx.fileId,
        filename: metadata.name,
        resourceKey: ctx.resourceKey,
        status,
      });
    }

    transitionToEditor = async () => {
      status.set(t('status.openingEditor'));
      teardownViewerSession();
      host.replaceChildren();
      setOpenMode('editor');
      await renderEditorMode(root, {
        fileId: ctx.fileId,
        resourceKey: ctx.resourceKey,
        prefetched: { metadata, bytes },
      });
    };

    status.set(t('status.readingPackage'));
    let validation: ReturnType<typeof validatePackage> | null = null;
    let entries: PackageEntries | null = null;
    try {
      const result = await readPackage(bytes);
      entries = result.entries;
      validation = validatePackage(entries, metadata.name);
    } catch (error) {
      if (!(error instanceof ZipReadError)) {
        throw error;
      }
      // Corrupt / not-a-zip: fall through to the not-renderable branch with
      // the validator's verdict marked as legacy or invalid based on filename.
      validation = validatePackageFallback(metadata.name);
    }

    if (!validation?.valid || !entries) {
      const legacy = validation?.legacy ?? isLegacyElp;
      const message =
        validation?.error ??
        (legacy
          ? t('viewer.legacyUnsupported')
          : t('viewer.packageUnreadable'));
      if (legacy) {
        renderLegacyCard(host, {
          filename: metadata.name,
          message: `${message} ${t('viewer.legacyClickEdit')}`,
        });
        status.set(t('status.legacyFile'), 'warning');
      } else {
        renderErrorCard(host, message);
        status.set(message, 'error');
      }
      return;
    }

    mounted = mountPackage(host, {
      entries,
      bytes,
      indexEntry: validation.shape.indexEntry ?? 'index.html',
      filename: metadata.name,
    });
    status.set(t('status.previewLoaded'), 'success');
  }

  function teardownViewerSession(): void {
    mounted?.teardown();
    mounted = null;
  }

  window.addEventListener('beforeunload', teardownViewerSession);
}

/**
 * Synthetic verdict for the case where the ZIP itself failed to decode. We
 * keep the same shape as `validatePackage` so the renderer branches stay
 * uniform.
 */
function validatePackageFallback(
  filename: string,
): ReturnType<typeof validatePackage> {
  const isLegacyByExtension = filename.toLowerCase().endsWith('.elp');
  return {
    valid: false,
    legacy: isLegacyByExtension,
    shape: {
      indexEntry: null,
      hasContentXml: false,
      hasScreenshot: false,
      hintCount: 0,
      legacyMarker: null,
    },
    error: isLegacyByExtension
      ? t('viewer.legacyUnsupported')
      : t('viewer.invalidPackage'),
  };
}
