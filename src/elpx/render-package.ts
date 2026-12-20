import {
  cancelPreviewDocument,
  loadPreviewDocument,
} from '../../vendor/workarea/interface/elements/preview/previewDocument.js';
import {
  addExternalMediaChild,
  collectImages,
  decodeEntry,
  inlineResources,
  isHtmlEntry,
  packageEntry,
  replacePdfEmbedsWithLinks,
} from '../../vendor/workarea/interface/elements/preview/previewResources.js';
import links from './links.js?raw';

export { readPackage } from './zip-reader';

declare global {
  interface Window {
    exeExternalMediaHost: {
      deferProviderFrames(html: string): string;
      attach(
        frame: HTMLIFrameElement,
        options: { inline: true; policy: { strict: true } },
      ): { detach(): void };
    };
  }
}

function openAttachment(bytes: BlobPart, name: string) {
  if (/\.pdf$/i.test(name)) {
    const url = URL.createObjectURL(
      new Blob([bytes], { type: 'application/pdf' }),
    );
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([bytes], { type: 'application/octet-stream' }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export interface PackageInput {
  entries: ReadonlyMap<string, Uint8Array>;
  indexEntry: string;
  filename: string;
  bytes: ArrayBuffer;
}

/** Render a local package in an existing opaque frame. Its host owns the player. */
export function renderPackage(
  frame: HTMLIFrameElement,
  input: PackageInput,
  {
    child,
    root,
    teacher = false,
    retryLabel,
  }: { child: string; root: string; teacher?: boolean; retryLabel?: string },
): () => void {
  const player = window.exeExternalMediaHost;
  const files: Record<string, Uint8Array | string> = addExternalMediaChild(
    Object.fromEntries(input.entries),
    child,
    player.deferProviderFrames,
  );
  const inventory = collectImages(files);
  let page = input.indexEntry;

  function show(path: string, url?: URL) {
    const assets = new Map(inventory.assets);
    const html = inlineResources(
      decodeEntry(files[path]),
      files,
      assets,
      path,
      root,
    );
    const body = replacePdfEmbedsWithLinks(html, files, path, 'PDF');
    page = path;
    loadPreviewDocument(frame, `${body}<script>${links}</script>`, assets, {
      page,
      images: inventory.images,
      teacher,
      retryLabel,
      url,
    });
  }

  function receive(event: MessageEvent) {
    if (event.source !== frame.contentWindow || event.origin !== 'null') return;
    const { type, href } = event.data ?? {};
    if (type === 'exe-download-elpx' && navigator.userActivation.isActive) {
      openAttachment(input.bytes, input.filename);
      return;
    }
    if (type !== 'drive-link' || typeof href !== 'string') return;
    const entry = packageEntry(files, href, page);
    if (entry && isHtmlEntry(entry.path)) {
      show(entry.path, entry.url);
    } else if (navigator.userActivation.isActive) {
      if (entry && input.entries.has(entry.path)) {
        openAttachment(
          entry.content,
          entry.path.split('/').pop() || 'download',
        );
      } else if (/^(https?:\/\/|\/\/|mailto:|tel:)/i.test(href)) {
        window.open(href, '_blank', 'noopener,noreferrer');
      }
    }
  }

  function dispose() {
    window.removeEventListener('message', receive);
    cancelPreviewDocument(frame);
  }
  window.addEventListener('message', receive);
  try {
    show(page);
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
