import { t } from '../i18n';
import {
  type BuildEditorBootHtmlOptions,
  buildEditorBootHtml,
} from './editor-boot';
import {
  type EditorMessage,
  isEditorMessage,
  normalizeBytes,
  type OpenFileRequestData,
  type SaveFileResponse,
} from './editor-messages';
import { resetEditorLocalStorage } from './editor-storage';

type MessageHandler = (message: EditorMessage) => void;

export interface OpenFileOptions {
  bytes: ArrayBuffer;
  filename: string;
}

export interface SavedFile {
  bytes: ArrayBuffer;
  filename?: string;
  /** Call after Drive accepts this revision. False means a newer edit is still pending. */
  confirm: () => Promise<boolean>;
}

export type EditorFrameOptions = Pick<BuildEditorBootHtmlOptions, 'hideUI'>;

export class EditorFrame {
  private readonly iframe: HTMLIFrameElement;
  private readonly handlers = new Set<MessageHandler>();
  private readonly options: EditorFrameOptions;
  private requestCounter = 0;
  private imported = false;
  private confirmsSave = false;
  private changes = 0;

  constructor(container: HTMLElement, options: EditorFrameOptions = {}) {
    this.options = options;
    this.iframe = document.createElement('iframe');
    this.iframe.className = 'editor-frame';
    this.iframe.title = 'eXeLearning editor';
    this.iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
    container.replaceChildren(this.iframe);
    window.addEventListener('message', this.handleMessage);
  }

  async load(): Promise<void> {
    // Drive is the source of truth — purge any Yjs/localStorage residue from
    // a previous session so /create cannot resurrect the last opened file
    // before our OPEN_FILE message swaps it for the blank template.
    await resetEditorLocalStorage();

    const html = await buildEditorBootHtml({
      parentOrigin: window.location.origin,
      hideUI: this.options.hideUI,
    });
    const ready = this.waitForType('EXELEARNING_READY', 30_000);
    this.iframe.srcdoc = html;
    const { capabilities } = await ready;
    this.confirmsSave =
      Array.isArray(capabilities) && capabilities.includes('CONFIRM_SAVE');
    // Defensive: re-apply hideUI in case the editor missed the initial config.
    if (this.options.hideUI) {
      this.post({
        type: 'CONFIGURE',
        requestId: this.nextRequestId('configure'),
        data: { hideUI: this.options.hideUI },
      });
    }
  }

  // The empty project can announce DOCUMENT_LOADED before our file arrives.
  // Only the matching OPEN_FILE_SUCCESS confirms this import.
  async openFile(options: OpenFileOptions): Promise<void> {
    this.imported = false;
    const requestId = this.nextRequestId('open');
    const success = this.waitForReply(
      ['OPEN_FILE_SUCCESS'],
      ['OPEN_FILE_ERROR'],
      requestId,
      60_000,
    );
    this.post(
      {
        type: 'OPEN_FILE',
        requestId,
        data: {
          bytes: options.bytes,
          filename: options.filename,
        } satisfies OpenFileRequestData,
      },
      [options.bytes],
    );
    try {
      await success;
      this.imported = true;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  async requestSave(): Promise<SavedFile> {
    if (!this.imported) throw new Error(t('error.editorNotReady'));
    const requestId = this.nextRequestId('save');
    const replyPromise = this.waitForReply(
      ['SAVE_FILE'],
      ['REQUEST_SAVE_ERROR'],
      requestId,
      60_000,
    );
    const changes = this.changes;
    this.post({
      type: 'REQUEST_SAVE',
      requestId,
      data: { confirmSave: this.confirmsSave },
    });
    const message = (await replyPromise) as unknown as SaveFileResponse;
    return {
      bytes: normalizeBytes(message.bytes),
      confirm: async () => {
        if (this.confirmsSave) {
          const state = this.waitForReply(
            ['STATE'],
            ['CONFIRM_SAVE_ERROR'],
            requestId,
            15_000,
          );
          this.post({ type: 'CONFIRM_SAVE', requestId });
          if ((await state).isDirty !== false) return false;
        }
        // Older editors signal a new edit after delivering the bytes.
        return changes === this.changes;
      },
      filename:
        typeof message.filename === 'string' ? message.filename : undefined,
    };
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  destroy(): void {
    this.imported = false;
    window.removeEventListener('message', this.handleMessage);
    this.handlers.clear();
    this.iframe.remove();
  }

  private nextRequestId(prefix: string): string {
    this.requestCounter += 1;
    return `gdrive-exelearning-${prefix}-${this.requestCounter}`;
  }

  private post(message: EditorMessage, transfer: Transferable[] = []): void {
    const target = this.iframe.contentWindow;
    if (!target) {
      throw new Error(t('error.editorFrameMissing'));
    }
    target.postMessage(message, window.location.origin, transfer);
  }

  private waitForType(type: string, timeoutMs: number): Promise<EditorMessage> {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        unsubscribe();
        reject(
          new Error(
            `Timed out waiting for ${type} from the eXeLearning editor.`,
          ),
        );
      }, timeoutMs);

      const unsubscribe = this.onMessage(message => {
        if (message.type === type) {
          window.clearTimeout(timeout);
          unsubscribe();
          resolve(message);
        }
      });
    });
  }

  private waitForReply(
    successTypes: readonly string[],
    errorTypes: readonly string[],
    requestId: string,
    timeoutMs: number,
  ): Promise<EditorMessage> {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        unsubscribe();
        reject(
          new Error(
            `Timed out waiting for the eXeLearning editor to respond to ${requestId}.`,
          ),
        );
      }, timeoutMs);

      const unsubscribe = this.onMessage(message => {
        if (message.requestId !== requestId) {
          return;
        }
        if (successTypes.includes(message.type)) {
          window.clearTimeout(timeout);
          unsubscribe();
          resolve(message);
          return;
        }
        if (errorTypes.includes(message.type)) {
          window.clearTimeout(timeout);
          unsubscribe();
          const errorMessage =
            typeof message.error === 'string' ? message.error : message.type;
          reject(
            new Error(
              `The eXeLearning editor reported an error: ${errorMessage}`,
            ),
          );
        }
      });
    });
  }

  private readonly handleMessage = (event: MessageEvent<unknown>): void => {
    if (
      event.source !== this.iframe.contentWindow ||
      event.origin !== window.location.origin ||
      !isEditorMessage(event.data)
    ) {
      return;
    }
    if (
      event.data.type === 'EXELEARNING_EVENT' &&
      event.data.event === 'PROJECT_DIRTY'
    ) {
      this.changes++;
    }
    for (const handler of this.handlers) {
      handler(event.data);
    }
  };
}
