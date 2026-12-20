import { EmbeddingClient } from '../../vendor/embedding/EmbeddingClient.js';
import { t } from '../i18n';
import {
  type BuildEditorBootHtmlOptions,
  buildEditorBootHtml,
} from './editor-boot';
import { resetEditorLocalStorage } from './editor-storage';

type EditorFrameOptions = Pick<BuildEditorBootHtmlOptions, 'hideUI'>;

export class EditorFrame extends EmbeddingClient {
  constructor(
    container: HTMLElement,
    private readonly options: EditorFrameOptions = {},
  ) {
    const iframe = document.createElement('iframe');
    super(iframe, {
      notReady: t('error.editorNotReady'),
      frameMissing: t('error.editorFrameMissing'),
      noBytes: t('error.savePayloadNoBytes'),
    });
    iframe.className = 'editor-frame';
    iframe.title = 'eXeLearning editor';
    iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
    container.replaceChildren(iframe);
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
    const ready = this.ready();
    this.iframe.srcdoc = html;
    await ready;
    if (this.options.hideUI) this.configure({ hideUI: this.options.hideUI });
  }

  destroy(): void {
    this.iframe?.remove();
    super.destroy();
  }
}
