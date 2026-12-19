import '../../vendor/player/exe-external-media-host.min.js';
import child from '../../vendor/player/exe-external-media-child.min.js?raw';
import {
  cancelPreviewDocument,
  loadPreviewDocument,
  PREVIEW_SANDBOX,
} from '../../vendor/preview/previewDocument.js';
import { addExternalMediaChild } from '../../vendor/preview/previewExternalMedia.js';
import {
  collectImages,
  decodeEntry,
  inlineResources,
  isHtmlEntry,
  packageEntry,
  replacePdfEmbedsWithLinks,
} from '../../vendor/preview/previewResources.js';
import { EDITOR_PATH } from '../config';
import links from './links.js?raw';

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

export interface MountedPackage {
  teardown: () => void;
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

/** Shared reader for /open and /view. No Drive client or credentials enter the frame. */
export function mountPackage(
  host: HTMLElement,
  input: {
    entries: ReadonlyMap<string, Uint8Array>;
    indexEntry: string;
    filename: string;
    bytes: ArrayBuffer;
  },
): MountedPackage {
  const player = window.exeExternalMediaHost;
  const files: Record<string, Uint8Array | string> = addExternalMediaChild(
    Object.fromEntries(input.entries),
    child,
    player.deferProviderFrames,
  );
  const inventory = collectImages(files);
  const root = new URL(EDITOR_PATH, document.baseURI).href;
  const frame = document.createElement('iframe');
  frame.title = input.filename;
  frame.className = 'viewer-frame';
  frame.setAttribute('sandbox', PREVIEW_SANDBOX);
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
    loadPreviewDocument(
      frame,
      body + '<script>' + links + '</script>',
      assets,
      { page, images: inventory.images, url },
    );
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

  host.replaceChildren(frame);
  const media = player.attach(frame, {
    inline: true,
    policy: { strict: true },
  });
  function teardown() {
    window.removeEventListener('message', receive);
    cancelPreviewDocument(frame);
    media.detach();
    frame.remove();
  }
  window.addEventListener('message', receive);
  try {
    show(page);
    return { teardown };
  } catch (error) {
    teardown();
    throw error;
  }
}
