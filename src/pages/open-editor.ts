import { StaticEditorFrame } from '../../vendor/embedding/EmbeddingClient.js';
import { requestAccessToken } from '../auth/google-token-client';
import { APP_BASE_URL, EDITOR_INDEX_PATH } from '../config';
import { createFile, type DriveFileMetadata } from '../drive/drive-api';
import { fetchEditableDriveFile } from '../drive/drive-download';
import { publishElpxThumbnail } from '../drive/drive-thumbnail';
import { saveDriveFile } from '../drive/drive-upload';
import { currentLocale, t } from '../i18n';
import { confirmOverwriteRemoteChange, SavingModal } from '../ui/dialogs';
import {
  closeEditor,
  renderEditorPage,
  requiredElement,
  setEditorTitle,
} from '../ui/editor-shell';
import { enableShareButton } from '../ui/share-link';
import { formatError, StatusView } from '../ui/status';

export interface EditorModeContext {
  fileId: string;
  resourceKey?: string;
  /**
   * Skip the network fetch when the viewer mode has already downloaded and
   * parsed the file. Token is not part of this — we still call
   * `requestAccessToken('none')` so save closures have a fresh one.
   */
  prefetched?: {
    metadata: DriveFileMetadata;
    bytes: Blob;
  };
}

export async function renderEditorMode(
  root: HTMLElement,
  ctx: EditorModeContext,
): Promise<void> {
  renderEditorPage(root, t('status.connecting'));
  const status = new StatusView(requiredElement(root, '#status'));
  const openButton = requiredElement(
    root,
    '#authorize-open',
  ) as HTMLButtonElement;
  const closeButton = requiredElement(
    root,
    '#back-to-drive',
  ) as HTMLButtonElement;
  const { fileId, resourceKey } = ctx;

  closeButton.addEventListener('click', () => closeEditor());

  openButton.addEventListener('click', () => {
    openButton.disabled = true;
    void openFromDrive('consent').catch((error: unknown) => {
      openButton.disabled = false;
      status.set(formatError(error), 'error');
    });
  });

  // Try silent auth first so users that have already granted access skip the
  // intermediate "Authorize and open" click. The first-ever open still
  // requires a click because Google Identity Services blocks consent prompts
  // without a user gesture. When we arrive with prefetched data from the
  // viewer the cached token is valid and the silent attempt resolves
  // instantly.
  void attemptSilentOpen();

  async function attemptSilentOpen(): Promise<void> {
    openButton.disabled = true;
    try {
      await openFromDrive('none');
    } catch (error) {
      if (openButton.hidden) {
        status.set(formatError(error), 'error');
        return;
      }
      openButton.disabled = false;
      status.set(t('status.clickAuthorizeOpen'));
    }
  }

  async function openFromDrive(prompt: 'none' | 'consent'): Promise<void> {
    status.set(t('status.requestingAuth'));
    const token = await requestAccessToken({
      prompt,
      interactive: prompt === 'consent',
    });
    openButton.hidden = true;

    let metadata: DriveFileMetadata;
    let bytes: Blob | Response;
    if (ctx.prefetched) {
      ({ metadata, bytes } = ctx.prefetched);
    } else {
      status.set(t('status.fetchingMetadata'));
      const fetched = await fetchEditableDriveFile({
        token,
        fileId,
        resourceKey,
      });
      metadata = fetched.metadata;
      bytes = fetched.response;
    }

    await openEditor(
      root,
      status,
      token,
      { ...metadata, resourceKey: resourceKey ?? metadata.resourceKey },
      await bytes.arrayBuffer(),
    );
  }
}

// Both /create and /open use the same import and durable save lifecycle.
export async function openEditor(
  root: HTMLElement,
  status: StatusView,
  token: string,
  initial: DriveFileMetadata,
  bytes: ArrayBuffer,
  created = false,
): Promise<void> {
  const button = requiredElement(root, '#save-drive') as HTMLButtonElement;
  const share = requiredElement(root, '#share-link') as HTMLButtonElement;
  const savingModal = new SavingModal();
  const legacy = initial.name.toLowerCase().endsWith('.elp');
  const targetName = initial.name.replace(/\.elp$/i, '.elpx');
  let file = initial;
  setEditorTitle(root, targetName);
  status.set(t('status.loadingEditor'));
  const editor = new StaticEditorFrame(requiredElement(root, '#editor-host'), {
    notReady: t('error.editorNotReady'),
    frameMissing: t('error.editorFrameMissing'),
    noBytes: t('error.savePayloadNoBytes'),
  });
  let editable = false;
  let changedDuringImport = false;
  try {
    await editor.load(EDITOR_INDEX_PATH, currentLocale());
    status.set(t('status.opening'));
    // Installing a project style can change the document before OPEN_FILE_SUCCESS.
    editor.onMessage(message => {
      if (
        message.type === 'EXELEARNING_READY' ||
        message.type === 'DOCUMENT_LOAD_ERROR'
      ) {
        editable = false;
        button.disabled = true;
        status.set(t('error.editorNotReady'), 'error');
      }
      if (
        message.type === 'EXELEARNING_EVENT' &&
        message.event === 'PROJECT_DIRTY'
      ) {
        if (editable) unsaved();
        else changedDuringImport = true;
      }
      if (editable && message.type === 'REQUEST_SAVE') button.click();
    });
    await editor.openFile({ bytes, filename: initial.name });
  } catch (error) {
    editor.destroy();
    throw error;
  }
  if (!legacy) bindShare();
  if (!legacy && file.capabilities?.canEdit === false) {
    status.set(t('status.openedReadOnly'), 'warning');
    return;
  }
  editable = true;
  button.disabled = false;
  status.set(
    legacy
      ? t('status.openedLegacy')
      : created
        ? t('status.created')
        : t('status.opened'),
    legacy ? 'warning' : 'success',
  );
  if (changedDuringImport) unsaved();
  button.addEventListener('click', () => void save());

  function bindShare() {
    share.disabled = true;
    if (file.capabilities?.canShare !== false) {
      enableShareButton(share, {
        token,
        fileId: file.id,
        filename: file.name,
        resourceKey: file.resourceKey,
        status,
      });
    }
  }

  function warn(event: BeforeUnloadEvent) {
    event.preventDefault();
  }
  function unsaved() {
    window.addEventListener('beforeunload', warn);
    status.set(t('status.unsaved'), 'warning');
  }

  async function save(): Promise<void> {
    if (!editable || button.disabled) return;
    button.disabled = true;
    savingModal.showSaving();
    try {
      status.set(t('status.requestingSave'));
      const payload = await editor.requestSave();
      // A legacy ELP stays intact. Only its new ELPX may be updated.
      const convert = legacy && file.id === initial.id;
      status.set(
        convert ? t('status.creatingFile') : t('status.checkingRemote'),
      );
      const saved = convert
        ? await createFile({
            token,
            name: targetName,
            bytes: payload.bytes,
            parentId: initial.parents?.[0],
          })
        : await saveDriveFile({
            token,
            snapshot: file,
            bytes: payload.bytes,
            resolveConflict: () => confirmOverwriteRemoteChange(file.name),
          });
      if (!saved) {
        status.set(t('status.saveCancelled'), 'warning');
        savingModal.hide();
        return;
      }
      if (saved.id !== file.id) {
        // A conflict copy becomes the target for retries, sharing and thumbnails.
        file = saved;
        const url = new URL(window.location.href);
        url.pathname = APP_BASE_URL + 'open/';
        url.searchParams.delete('folderId');
        url.searchParams.set('fileId', file.id);
        url.searchParams.set('mode', 'editor');
        window.history.replaceState(null, '', url);
        setEditorTitle(root, file.name);
        bindShare();
      } else {
        file = { ...file, ...saved };
      }
      // The file is already stored. A lost acknowledgement must keep the editor dirty.
      if (await payload.confirm().catch(() => false)) {
        window.removeEventListener('beforeunload', warn);
        status.set(t('status.saved'), 'success');
      } else {
        unsaved();
      }
      savingModal.hide();
      void publishElpxThumbnail({
        token,
        fileId: file.id,
        resourceKey: file.resourceKey,
        bytes: payload.bytes,
      });
    } catch (error) {
      savingModal.showError(formatError(error));
      status.set(formatError(error), 'error');
    } finally {
      button.disabled = !editable;
    }
  }
}
