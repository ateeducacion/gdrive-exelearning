import { decodeEntry, isHtmlEntry } from './previewResources.js';

const CHILD_FILE = 'exe-external-media-child.min.js';

/** Where the child lives in a snapshot. */
export const EXTERNAL_MEDIA_CHILD_PATH = `libs/${CHILD_FILE}`;

/**
 * Add the child to a snapshot file map (path → bytes/string): the file itself, and one
 * script tag for it in every HTML document, relative to that entry's depth. Every HTML entry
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
        // iDevice templates are fragments inserted into a page that already has the player.
        const template = /^idevices\/[\w-]+\/[\w.-]+\.html$/i.test(path);
        output[path] = template || html.includes(tag)
            ? html
            : html.replace(/<head(?:\s[^>]*)?>|$/i, match => (match ? match + tag : tag));
    }
    return output;
}
