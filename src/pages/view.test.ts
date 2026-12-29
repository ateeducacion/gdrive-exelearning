import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_LIMITS } from '../../vendor/embedding/package-reader.min.js';
import { t } from '../i18n';
import { renderErrorCard } from '../ui/viewer-shell';
import { renderPublicView } from './view';

vi.mock('../config', () => ({ requireGoogleApiKey: () => 'local-only' }));
vi.mock('../elpx/mount-package', () => ({ mountPackage: vi.fn() }));
vi.mock('../ui/editor-shell', () => ({
  requiredElement: () => ({}),
  setEditorTitle: vi.fn(),
}));
vi.mock('../ui/status', () => ({
  StatusView: class {
    set = vi.fn();
  },
}));
vi.mock('../ui/viewer-shell', () => ({
  renderErrorCard: vi.fn(),
  renderPublicViewerPage: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const max = DEFAULT_LIMITS.maxCompressedBytes;
it.each([
  [max + 1, 0],
  [max, 1],
  [undefined, 1],
] as const)(
  'downloads a public file of declared size %s exactly %i times',
  async (size, expected) => {
    vi.stubGlobal('window', { location: { search: '?fileId=local' } });
    const media = vi.fn(() => new Response('mock'));
    const metadata = vi.fn(() =>
      Response.json({
        id: 'local',
        name: 'Course.elpx',
        size: size?.toString(),
      }),
    );
    vi.stubGlobal('fetch', async (url: string) =>
      new URL(url).searchParams.has('alt') ? media() : metadata(),
    );
    await renderPublicView({} as HTMLElement);
    expect(metadata).toHaveBeenCalledTimes(1);
    expect(media).toHaveBeenCalledTimes(expected);
    if (!expected) {
      expect(renderErrorCard).toHaveBeenCalledWith(
        expect.anything(),
        t('error.packageTooLarge', { size: max + 1, max }),
      );
    }
  },
);
