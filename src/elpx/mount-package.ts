import '../../vendor/player/exe-external-media-host.min.js';
import {
  type PackageInput,
  PREVIEW_SANDBOX,
  renderPackage,
} from '../../vendor/embedding/package-reader.min.js';
import child from '../../vendor/player/exe-external-media-child.min.js?raw';
import { EDITOR_PATH } from '../config';
import { t } from '../i18n';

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
    dispose = renderPackage(frame, input, {
      child,
      root,
      retryLabel: t('viewer.retry'),
    });
    return { teardown };
  } catch (error) {
    teardown();
    throw error;
  }
}
