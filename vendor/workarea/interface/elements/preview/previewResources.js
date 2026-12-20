/** Resolve exported entries and prepare local resources for one opaque document. */
import { escapeHtml } from '../../../utils/escapeHtml.js';

const PREVIEW_MIME_TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
    webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
    eot: 'application/vnd.ms-fontobject', css: 'text/css', json: 'application/json', js: 'text/javascript', mjs: 'text/javascript',
    html: 'text/html', htm: 'text/html', glb: 'model/gltf-binary', stl: 'model/stl',
    mp3: 'audio/mpeg', mp4: 'video/mp4', m4v: 'video/mp4', m4a: 'audio/mp4', webm: 'video/webm',
    ogg: 'audio/ogg', oga: 'audio/ogg', ogv: 'video/ogg', wav: 'audio/wav', vtt: 'text/vtt',
};

/** Whether a snapshot entry is an HTML document, by path. */
export function isHtmlEntry(path) {
    return /\.x?html?$/i.test(path);
}

/** A snapshot entry as text: the exporter supplies strings or bytes. */
export function decodeEntry(content) {
    if (content == null) return null;
    return typeof content === 'string' ? content : new TextDecoder().decode(content);
}

export const CHILD_FILE = 'exe-external-media-child.min.js';
export const EXTERNAL_MEDIA_CHILD_PATH = 'libs/' + CHILD_FILE;

/**
 * Add the child to a snapshot file map (path → bytes/string): the file itself, and one
 * script tag for it in every document, relative to that entry's depth. Every HTML entry
 * also goes through `deferFrames`, the host bundle's `deferProviderFrames`. Entries that
 * are not HTML are returned by reference.
 */
export function addExternalMediaChild(files, childSource, deferFrames = html => html) {
    const output = { [EXTERNAL_MEDIA_CHILD_PATH]: childSource };
    for (const [path, content] of Object.entries(files)) {
        if (path === EXTERNAL_MEDIA_CHILD_PATH) continue;
        if (!isHtmlEntry(path)) {
            output[path] = content;
            continue;
        }
        const prefix = '../'.repeat(path.split('/').length - 1);
        const tag = `<script src="${prefix}${EXTERNAL_MEDIA_CHILD_PATH}"></script>`;
        const html = deferFrames(decodeEntry(content));
        // First in <head>, before any script of the page; a document without one gets it
        // at the end, where it still runs before DOMContentLoaded and cannot disturb a doctype.
        // Templates are inserted into a document that already has the player.
        const fragment = /^idevices\/[\w-]+\/[\w.-]+\.html$/i.test(path) && !/<(?:!doctype\s+html|html|head|body)\b/i.test(html);
        output[path] = fragment || html.includes(tag)
            ? html
            : html.replace(/<head(?:\s[^>]*)?>|$/i, match => (match ? match + tag : tag));
    }
    return output;
}

/** Resolve within the exported package. Never substitute a different file with the same basename. */
export function packageEntry(files, ref, page = 'index.html') {
    if (typeof ref !== 'string' || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(ref)) return;
    try {
        const url = new URL(ref, 'https://preview.invalid/' + page);
        if (url.origin !== 'https://preview.invalid') return;
        const path = decodeURIComponent(url.pathname.slice(1));
        if (path && Object.hasOwn(files, path)) return { path, url, content: files[path] };
    } catch {
        // Invalid escapes do not name a packaged resource.
    }
}

// Games may pick an image synchronously at run time. Share the inventory, never an object URL.
export function collectImages(files) {
    const assets = new Map();
    const images = [];
    for (const name of Object.keys(files)) {
        if (!/^(?:content\/resources|theme)\//.test(name) || !inlineMime(name).startsWith('image/')) continue;
        inlineUrl(files[name], name, assets);
        images.push([name, assets.get(files[name]).index]);
    }
    return { assets, images };
}

/** Resolve local references into the page's own asset map. The installed root ends in a slash. */
export function inlineResources(html, files, assets, page = 'index.html', root = '/', nested = false) {
    const local = ref => packageEntry(files, ref, page)?.content;
    // A nested frame cannot read a blob URL minted by its opaque parent.
    if (!nested) {
        html = html.replace(/(<iframe\b[^>]*?\ssrc=["'])([^"']+)(["'])/gi, (match, prefix, ref, suffix) => {
            const path = packageEntry(files, ref, page)?.path;
            if (!path || !isHtmlEntry(path)) return match;
            if (!assets.has(path)) {
                // Render just the requested document of an extracted website, within its own directory.
                const directory = path.slice(0, path.lastIndexOf('/') + 1);
                const child = (requested = path) => {
                    if (typeof requested !== 'string' || !requested.startsWith(directory) ||
                        !isHtmlEntry(requested) || !Object.hasOwn(files, requested)) return;
                    const inner = new Map();
                    const body = inlineResources(decodeEntry(files[requested]), files, inner, requested, root, true);
                    return { html: body, page: requested, blobs: Array.from(inner.values(), item => item.blob) };
                };
                assets.set(path, { index: assets.size, child });
            }
            return prefix + 'exe-preview-asset:' + assets.get(path).index + suffix;
        });
    }
    // Some iDevices also store URLs in data attributes and escaped JSON.
    html = html.replace(/(\s(?:href|src|data|data-model-src|data-magnifysrc)=["']|&quot;)((?:\.\.?\/)*content\/resources\/[^"'&<>]+)/gi,
        (match, prefix, path) => {
            // JSON iDevices can offer any packaged file for download. Ordinary document links open in the viewer.
            if (prefix !== '&quot;') {
                const mime = inlineMime(path);
                const embedded = !/^\shref/i.test(prefix);
                if (!/^(image|audio|video)\//.test(mime) && !(embedded && /^(text\/html|model\/)/.test(mime))) return match;
            }
            const file = local(path);
            return file ? prefix + inlineUrl(file, path, assets) : match;
        },
    );
    html = html.replace(
        /(data-idevice-path="((?:\.\.?\/)*idevices\/[\w-]+\/)"[^>]*?data-idevice-template=")([\w.-]+\.html)"/gi,
        (match, prefix, dir, file) => {
            const template = decodeEntry(local(dir + file));
            if (!template) return match;
            return prefix + escapeHtml(template) + '"';
        },
    );
    // Games build icon URLs at runtime. Only installed iDevices have a public directory.
    html = html.replace(/data-idevice-path="(?:\.\.?\/)*idevices\/([\w-]+)\/"/gi,
        (_, name) => 'data-idevice-path="' + root + 'files/perm/idevices/base/' + name + '/export/"',
    );

    // Inline styles resolve against the document. Linked sheets have their own directory.
    html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>|\sstyle\s*=\s*(["']).*?\1/gis,
        (style, quote) => inlineCssUrls(style, page, files, assets, quote === '"' ? "'" : '"'),
    );

    // Inline CSS: <link rel="stylesheet" href="path"> (any attribute order)
    html = html.replace(
        /<link\s+(?=[^>]*rel=["']stylesheet["'])(?=[^>]*href=["']([^"']+)["'])[^>]*\/?>/gi,
        (match, href) => {
            const sheet = packageEntry(files, href, page);
            const content = decodeEntry(sheet?.content);
            if (content) {
                const css = inlineCssUrls(content, sheet.path, files, assets);
                const escaped = css.replace(/<\/style/gi, '<\\/style');
                const safeHref = href.replace(/\*\//g, '* /');
                return `<style>/* ${safeHref} */\n${escaped}</style>`;
            }
            return match;
        },
    );

    // Inline JS: <script src="path"> </script> (note: space inside tag is common)
    html = html.replace(
        /<script\s+[^>]*src=["']([^"']+)["'][^>]*>[^<]*<\/script>/gi,
        (match, src) => {
            // MathJax locates its own extensions and glyph ranges relative to its script.
            if (/^(?:\.\.?\/)*libs\/exe_math\/tex-mml-svg\.js$/i.test(src)) {
                return '<script src="' + root + 'app/common/exe_math/tex-mml-svg.js"></script>';
            }
            // An opaque document cannot fetch the export manifest's relative paths.
            if (src.endsWith('libs/exe_elpx_download/exe_elpx_download.js')) {
                return "<script>window.downloadElpx = () => parent.postMessage({type:'exe-download-elpx'},'*');</script>";
            }
            let content = decodeEntry(local(src));
            if (content) {
                if (/^(?:\.\.?\/)*libs\/common\.js$/i.test(src)) {
                    content = 'window.MATHJAX_BASE_PATH=' + JSON.stringify(root + 'app/common/exe_math') + ';\n' + content;
                }
                // Relative imports have no directory in a data document. Resolve packaged module siblings.
                const module = /\stype=["']module["']/i.test(match);
                if (module) {
                    const dir = src.slice(0, src.lastIndexOf('/') + 1);
                    content = content.replace(/(\b(?:from|import)\s*(?:\(\s*)?["'])\.\/([\w.-]+\.m?js)(["'])/g, (original, prefix, name, suffix) => {
                        const file = local(dir + name);
                        return file ? prefix + inlineUrl(file, name, assets) + suffix : original;
                    });
                }
                // Escape </script> inside JS to prevent premature tag closing
                const escaped = content.replace(/<\/script/gi, '<\\/script');
                const safeSrc = src.replace(/\*\//g, '* /');
                return `<script${module ? ' type="module"' : ''}>/* ${safeSrc} */\n${escaped}</script>`;
            }
            return match;
        },
    );

    // Only exact, literal package references can be resolved before execution.
    html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, script => script.replace(
        /(\b(?:fetch|import)\s*\(\s*)(["'])([^"'\s]+)\2(?=\s*[,)])/g,
        (match, prefix, quote, ref) => {
            const file = local(ref);
            return file ? prefix + quote + inlineUrl(file, ref, assets) + quote : match;
        },
    ));

    // A video may carry both src and poster, so rewrite the attributes inside each tag.
    return html.replace(/<(?:img|video|audio|source|track)\b[^>]*>/gi, tag =>
        tag.replace(/(\s(?:src|poster)=["'])([^"']+)(["'])/gi, (match, prefix, src, suffix) => {
            const content = local(src);
            if (!(content instanceof ArrayBuffer || content instanceof Uint8Array || content instanceof Blob)) return match;
            return `${prefix}${inlineUrl(content, src, assets)}${suffix}`;
        }),
    );
}

// Stylesheet references resolve against the sheet, inline styles against the page.
function inlineCssUrls(css, cssPath, files, assets, quote = '"') {
    return css.replace(/url\(\s*(["']?)([^"')]+?)\1\s*\)/gi, (match, _quote, ref) => {
        const entry = packageEntry(files, ref, cssPath);
        return entry?.content ? `url(${quote}${inlineUrl(entry.content, entry.path, assets)}${quote})` : match;
    });
}

// A native media Blob keeps its backing store through structured clone.
function inlineUrl(content, path, assets) {
    if (!assets.has(content)) {
        const type = inlineMime(path);
        let blob = content instanceof Blob ? content : new Blob([content], { type });
        if (type.startsWith('image/') && blob.type !== type) blob = blob.slice(0, blob.size, type);
        assets.set(content, { index: assets.size, blob });
    }
    return 'exe-preview-asset:' + assets.get(content).index;
}

function inlineMime(path) {
    const ext = path.split(/[?#]/)[0].split('.').pop().toLowerCase();
    return Object.hasOwn(PREVIEW_MIME_TYPES, ext) ? PREVIEW_MIME_TYPES[ext] : 'application/octet-stream';
}

// PDF.js runs in its own trusted tab. Only rewrite PDFs present in this export.
export function replacePdfEmbedsWithLinks(html, files, page, label) {
    const replace = (original, _pre, _q, src) => {
        const entry = packageEntry(files, src, page);
        if (!entry?.content) return original;
        const name = entry.path.split('/').pop();
        return (
            `<p class="exe-preview-pdf-link"><a href="${escapeHtml(src)}">` +
            `${escapeHtml(label)}: ${escapeHtml(name)}</a></p>`
        );
    };
    html = html.replace(
        /<object([^>]*?)data=(["'])([^"']*\.pdf(?:[?#][^"']*)?)\2([^>]*)>[\s\S]*?<\/object>/gi,
        replace,
    );
    html = html.replace(
        /<embed([^>]*?)src=(["'])([^"']*\.pdf(?:[?#][^"']*)?)\2([^>]*?)\/?>/gi,
        replace,
    );
    html = html.replace(
        /<iframe([^>]*?)src=(["'])([^"']*\.pdf(?:[?#][^"']*)?)\2([^>]*)>[\s\S]*?<\/iframe>/gi,
        replace,
    );
    return html;
}
