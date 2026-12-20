import { EDITOR_INDEX_PATH, EDITOR_PATH } from '../config';
import { currentLocale } from '../i18n';

export interface BuildEditorBootHtmlOptions {
  parentOrigin: string;
  trustedOrigins?: string[];
  hideUI?: Partial<EditorHideUI>;
}

export interface EditorHideUI {
  fileMenu: boolean;
  saveButton: boolean;
  shareButton: boolean;
  userMenu: boolean;
  downloadButton: boolean;
  helpMenu: boolean;
}

const DEFAULT_HIDE_UI: EditorHideUI = {
  fileMenu: true,
  saveButton: true,
  shareButton: false,
  userMenu: true,
  downloadButton: false,
  helpMenu: false,
};

/**
 * Editor DOM ids that the embedded editor exposes for the in-editor toolbar.
 * We hide them with `display: none !important` as a hard backstop in case the
 * built-in `hideUI` config does not catch a particular element. This mirrors
 * the same defensive list used by wp-exelearning so the parent UI is the only
 * "Save" affordance the user sees.
 */
const FORCE_HIDE_SELECTORS = [
  '#dropdownFile',
  '#head-top-save-button',
  '#head-bottom-user-logged',
  '#exe-concurrent-users',
  '#mobile-navbar-button-save',
  '#mobile-navbar-button-openuserodefiles',
] as const;

/**
 * Fetches the static eXeLearning editor's index.html and returns a transformed
 * HTML string suitable for an iframe `srcdoc`. The transformation:
 *
 *   1. Adds a <base href> pointing at the deployed editor folder so that
 *      relative URLs in the editor's HTML still resolve correctly when the
 *      iframe is loaded via about:srcdoc (which has no real URL).
 *   2. Injects window.__EXE_EMBEDDING_CONFIG__ BEFORE any editor script runs,
 *      so the editor's RuntimeConfig picks up the explicit basePath, parent
 *      origin, trusted origins and hideUI flags.
 *   3. Adds a defensive style sheet that force-hides editor-internal UI we
 *      replace from the parent (file menu, save button, user menu).
 *   4. Injects a tiny Ctrl/Cmd+S bridge that forwards REQUEST_SAVE to the
 *      parent.
 *
 * The editor's own EmbeddingBridge (public/app/core/EmbeddingBridge.js) emits
 * the canonical EXELEARNING_READY and DOCUMENT_LOADED events, so we must NOT
 * fake them from this side.
 */
export async function buildEditorBootHtml(
  options: BuildEditorBootHtmlOptions,
): Promise<string> {
  const response = await fetch(EDITOR_INDEX_PATH, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(
      `The eXeLearning static editor is not installed at ${EDITOR_INDEX_PATH}. Run "make download-editor" or "make build-editor".`,
    );
  }

  // v4.0.6 resolves this against about:srcdoc, leaving MathJax and save pending.
  // Newer editors already use the injected base URL.
  const html = (await response.text()).replace(
    "window.MATHJAX_BASE_PATH = './app/common/exe_math';",
    "window.MATHJAX_BASE_PATH = new URL('./app/common/exe_math', document.baseURI).href;",
  );
  const dom = new DOMParser().parseFromString(html, 'text/html');

  const editorBaseHref = new URL(
    EDITOR_PATH,
    window.location.origin,
  ).toString();
  const editorBasePath = new URL(
    EDITOR_PATH,
    window.location.origin,
  ).pathname.replace(/\/+$/, '');

  // Replace any existing <base> element so relative URLs resolve against the editor folder.
  dom.querySelector('base')?.remove();
  const base = dom.createElement('base');
  base.href = editorBaseHref;
  dom.head.prepend(base);

  // window.__EXE_EMBEDDING_CONFIG__ must exist BEFORE the editor's runtime reads it.
  // RuntimeConfig.create() in app/core/RuntimeConfig.js reads it during the editor bootstrap,
  // long before our 'load' event listener could attach a script.
  const trustedOrigins = options.trustedOrigins ?? [options.parentOrigin];
  const hideUI: EditorHideUI = { ...DEFAULT_HIDE_UI, ...options.hideUI };
  const config = dom.createElement('script');
  config.textContent = `window.__EXE_EMBEDDING_CONFIG__ = ${JSON.stringify({
    basePath: editorBasePath,
    parentOrigin: options.parentOrigin,
    trustedOrigins,
    hideUI,
    locale: currentLocale(),
  })};`;
  dom.head.insertBefore(config, base.nextSibling);

  // Defensive CSS to hide the editor's internal save / file menu / user menu
  // even if the editor reorders or recreates them after the initial render.
  const style = dom.createElement('style');
  style.textContent = `${FORCE_HIDE_SELECTORS.join(',\n')} { display: none !important; }`;
  dom.head.append(style);

  // Bridge:
  //   1. Repair tinymce.documentBaseURL on Firefox-srcdoc. TinyMCE 5's
  //      EditorManager.setup() reads document.location.href, which is
  //      'about:srcdoc' inside an iframe srcdoc. Its URI parser sees the
  //      'about:srcdoc' string, matches /^([\w-]+):([^/]{2})/ (where
  //      [^/]{2} consumes "sr") and treats it as a fully-parsed URI,
  //      leaving .path / .directory undefined. Every editor instance built
  //      after that has a broken documentBaseURI, and the first toAbsolute()
  //      against a relative URL crashes in toAbsPath with "can't access
  //      property 'split', e is undefined" (Firefox-only — Chromium does
  //      not surface this code path the same way). document.baseURI
  //      reflects our <base href> and is a real http(s) URL, so we
  //      re-anchor tinymce.documentBaseURL with it before any
  //      tinymce.init() call. See
  //      https://github.com/exelearning/exelearning/issues/1799.
  //   2. Forward Ctrl/Cmd+S to the parent.
  const bridge = dom.createElement('script');
  bridge.textContent = `
(() => {
  if (window.tinymce && document.baseURI) {
    try { window.tinymce.documentBaseURL = document.baseURI; } catch (_) {}
  }
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      // Older editors also trigger a download from the hidden Save button.
      event.stopImmediatePropagation();
      window.parent.postMessage({ type: 'REQUEST_SAVE' }, window.__EXE_EMBEDDING_CONFIG__.parentOrigin);
    }
  }, true);
})();`;
  dom.body.append(bridge);

  return `<!doctype html>\n${dom.documentElement.outerHTML}`;
}
