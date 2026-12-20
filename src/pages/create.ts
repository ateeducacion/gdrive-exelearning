import { requestAccessToken } from '../auth/google-token-client';
import { BLANK_TEMPLATE_PATH } from '../config';
import { createFile, listFiles } from '../drive/drive-api';
import {
  type DriveCreateState,
  parseDriveStateFromParams,
} from '../drive/drive-state';
import { t } from '../i18n';
import {
  closeEditor,
  renderEditorPage,
  requiredElement,
} from '../ui/editor-shell';
import { formatError, StatusView } from '../ui/status';
import { openEditor } from './open-editor';

export async function renderCreate(root: HTMLElement): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const state = parseDriveStateFromParams(params, 'create');
  if (state.action !== 'create') {
    throw new Error(t('error.createOnly'));
  }
  const createState = state;
  cleanCreateUrl(createState);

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

  openButton.textContent = t('toolbar.authorizeCreate');
  closeButton.addEventListener('click', () => closeEditor());

  openButton.addEventListener('click', () => {
    openButton.disabled = true;
    void createInDrive('consent').catch((error: unknown) => {
      openButton.disabled = false;
      status.set(formatError(error), 'error');
    });
  });

  void attemptSilentCreate();

  async function attemptSilentCreate(): Promise<void> {
    openButton.disabled = true;
    try {
      await createInDrive('none');
    } catch (error) {
      if (openButton.hidden) {
        status.set(formatError(error), 'error');
        return;
      }
      openButton.disabled = false;
      status.set(t('status.clickAuthorizeCreate'));
    }
  }

  async function createInDrive(prompt: 'none' | 'consent'): Promise<void> {
    status.set(t('status.requestingAuth'));
    const token = await requestAccessToken({
      prompt,
      interactive: prompt === 'consent',
    });
    openButton.hidden = true;

    status.set(t('status.loadingTemplate'));
    const templateResponse = await fetch(BLANK_TEMPLATE_PATH);
    if (!templateResponse.ok) {
      throw new Error(`Blank template is missing at ${BLANK_TEMPLATE_PATH}.`);
    }
    // Get one buffer for Drive upload and a separate copy for the editor
    // OPEN_FILE call. The editor's postMessage transfers the ArrayBuffer,
    // which would otherwise detach the buffer we just used to upload.
    const driveBytes = await templateResponse.clone().arrayBuffer();
    const editorBytes = await templateResponse.arrayBuffer();

    status.set(t('status.creatingFile'));
    const filename = await pickUntitledFilename(token, createState.folderId);
    const created = await createFile({
      token,
      name: filename,
      bytes: driveBytes,
      parentId: createState.folderId,
      fileId: createState.folderId,
      resourceKey: createState.folderResourceKey,
    });

    await openEditor(root, status, token, created, editorBytes, true);
  }
}

const DEFAULT_FILENAME = 'Untitled.elpx';
const NUMBERED_FILENAME_REGEX = /^Untitled \((\d+)\)\.elpx$/;

/**
 * Pick a non-colliding filename ("Untitled.elpx", then "Untitled (1).elpx",
 * "Untitled (2).elpx", …) by listing existing files in the target folder.
 *
 * Uses the `drive.file` scope, so this only sees files our app has created or
 * opened — that is exactly the set we are likely to clash with on repeated
 * "New" actions, which is what the user cares about. A duplicate of a
 * `Untitled.elpx` someone else created in the same folder is invisible to us
 * and harmless because Drive identifies files by id, not by name.
 */
async function pickUntitledFilename(
  token: string,
  folderId: string | undefined,
): Promise<string> {
  // Use a permissive `name contains 'Untitled'` query and do the precise
  // matching client-side: building a `name contains 'Untitled ('` literal
  // works against Drive but is fragile across API versions, and the cost of
  // pulling a few extra rows we discard locally is negligible.
  const queryParts = ['trashed=false', "name contains 'Untitled'"];
  if (folderId) {
    queryParts.push(`'${folderId.replace(/'/g, "\\'")}' in parents`);
  }

  const existing = new Set<string>();
  try {
    const result = await listFiles({ token, query: queryParts.join(' and ') });
    for (const file of result.files) {
      if (typeof file.name === 'string') {
        existing.add(file.name);
      }
    }
    console.log('[gdrive-exelearning] Existing Untitled files in folder:', [
      ...existing,
    ]);
  } catch (error) {
    console.warn(
      '[gdrive-exelearning] Could not list existing Untitled files; using default name:',
      error,
    );
    return DEFAULT_FILENAME;
  }

  if (!existing.has(DEFAULT_FILENAME)) {
    return DEFAULT_FILENAME;
  }

  let highest = 0;
  for (const name of existing) {
    const match = NUMBERED_FILENAME_REGEX.exec(name);
    if (match) {
      const value = Number.parseInt(match[1], 10);
      if (Number.isFinite(value) && value > highest) {
        highest = value;
      }
    }
  }
  return `Untitled (${highest + 1}).elpx`;
}

/**
 * Replace the URL-encoded JSON `?state=` query with a compact, readable form so
 * the address bar stays clean while the editor is loaded. The parsed state has
 * already been captured by the caller.
 */
function cleanCreateUrl(state: DriveCreateState): void {
  const url = new URL(window.location.href);
  url.search = '';
  if (state.folderId) {
    url.searchParams.set('folderId', state.folderId);
  }
  if (state.userId) {
    url.searchParams.set('userId', state.userId);
  }
  window.history.replaceState(null, '', url.toString());
}
