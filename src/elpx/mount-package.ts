import '../../vendor/player/exe-external-media-host.min.js';
import {
  mountPackage as mountReader,
  type PackageInput,
} from '../../vendor/embedding/package-reader.min.js';
import child from '../../vendor/player/exe-external-media-child.min.js?raw';
import { EDITOR_PATH } from '../config';
import { t } from '../i18n';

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
  host.replaceChildren(frame);
  const teardown = mountReader(frame, input, {
    child,
    root,
    retryLabel: t('viewer.retry'),
  });
  return { teardown };
}
