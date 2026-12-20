import '../../vendor/player/exe-external-media-host.min.js';
import child from '../../vendor/player/exe-external-media-child.min.js?raw';
import { PREVIEW_SANDBOX } from '../../vendor/preview/previewDocument.js';
import { EDITOR_PATH } from '../config';
import { type PackageInput, renderPackage } from './render-package';

export interface MountedPackage {
  teardown: () => void;
}

/** Shared reader for /open and /view. No Drive client or credentials enter the frame. */
export function mountPackage(
  host: HTMLElement,
  input: PackageInput,
): MountedPackage {
  const root = new URL(EDITOR_PATH, document.baseURI).href;
  const frame = document.createElement('iframe');
  frame.title = input.filename;
  frame.className = 'viewer-frame';
  frame.setAttribute('sandbox', PREVIEW_SANDBOX);
  host.replaceChildren(frame);
  const media = window.exeExternalMediaHost.attach(frame, {
    inline: true,
    policy: { strict: true },
  });
  let dispose: (() => void) | undefined;
  function teardown() {
    dispose?.();
    media.detach();
    frame.remove();
  }
  try {
    dispose = renderPackage(frame, input, { child, root });
    return { teardown };
  } catch (error) {
    teardown();
    throw error;
  }
}
