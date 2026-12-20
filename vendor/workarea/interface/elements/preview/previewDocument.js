/**
 * Each opaque document creates its own object URLs. The bootstrap receives one
 * page before author scripts run. Only embedded websites can request more pages.
 */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-downloads allow-presentation';
const pending = new WeakMap();

export function cancelPreviewDocument(frame) {
    pending.get(frame)?.();
}

export function loadPreviewDocument(frame, html, assets, options = {}) {
    const { page, images, url, teacher, retryLabel } = options;
    cancelPreviewDocument(frame);
    const sandbox = frame.getAttribute('sandbox');
    if (!assets || !sandbox || sandbox.split(/\s+/).some(token => !PREVIEW_SANDBOX.split(' ').includes(token))) {
        throw new Error('Author content requires an opaque sandbox');
    }

    // Replace src directly. Clearing it first navigates through about:blank on every page change.
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen");
    frame.removeAttribute('srcdoc');
    const owner = frame.ownerDocument.defaultView;
    const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
    // Bound only the bootstrap. Embedded sites can request pages for the life of the document.
    const timer = owner.setTimeout(() => {
        cancel();
        frame.src = 'about:blank';
        const retry = frame.ownerDocument.createElement('button');
        retry.type = 'button';
        retry.textContent = retryLabel || 'Preview failed to load. Try again.';
        retry.onclick = () => loadPreviewDocument(frame, html, assets, options);
        const display = frame.style.display;
        frame.style.display = 'none';
        frame.before(retry);
        pending.set(frame, () => {
            pending.delete(frame);
            retry.onclick = null;
            retry.remove();
            frame.style.display = display;
        });
    }, 15000);
    const cancel = () => {
        owner.clearTimeout(timer);
        owner.removeEventListener('message', respond);
        pending.delete(frame);
    };
    const respond = event => {
        if (!event.source || event.source !== frame.contentWindow || event.origin !== 'null' ||
            event.data !== token || event.ports?.length !== 1) return;
        cancel();
        const [port] = event.ports;
        const entries = Array.from(assets.values());
        const blobs = entries.map(item => item.blob ?? null);
        try {
            port.postMessage({ html, blobs, page, images, render });
        } catch (error) {
            port.close();
            throw error;
        }
        if (!blobs.includes(null)) return port.close();

        // Only a page with an embedded website needs later deliveries. Never fetch a URL on its behalf.
        pending.set(frame, () => {
            pending.delete(frame);
            port.onmessage = null;
            port.close();
        });
        port.onmessage = ({ data, ports }) => {
            if (ports.length !== 1 || !Number.isInteger(data?.index)) return;
            try {
                const child = entries[data.index]?.child?.(data.page);
                if (!child) return;
                const names = images?.map(([name, index]) => [name, child.blobs.push(blobs[index]) - 1]);
                ports[0].postMessage({ ...child, images: names, render });
            } finally {
                ports[0].close();
            }
        };
    };
    pending.set(frame, cancel);
    owner.addEventListener('message', respond);
    // Only the host can select teacher mode. A course link can only forward reader state.
    const params = new URLSearchParams();
    if (teacher === true) params.set('exe-teacher', '1');
    for (const key of ['q', 'nav', 'exe-presentation']) {
        if (url?.searchParams.has(key)) params.set(key, url.searchParams.get(key));
    }
    frame.src = 'data:text/html;charset=utf-8,' + encodeURIComponent(String.raw`<!doctype html><body hidden><script>
    (() => {
        if (window.origin !== 'null' || parent === window) return;
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
            port1.onmessage = null;
            if (!data.blobs.includes(null)) port1.close();
            const script = document.createElement('script');
            script.payload = { ...data, channel: port1 };
            script.textContent = data.render;
            document.body.appendChild(script);
        };
        const params = new URLSearchParams(location.search);
        const index = Number(params.get('frame'));
        const page = params.get('page') ?? undefined;
        parent.postMessage(params.has('frame') ? { index, page } : '${token}', '*', [port2]);
    })();
    </script>`).replaceAll("'", '%27') + '?' + params + (url?.hash ?? '');
}

// Keep the loader URL small and independent of page size. Only the opaque frame runs this
// fixed source. The document and media cross the port as data, outside the script text.
const render = String.raw`(() => {
    const { html, blobs, images, page, channel } = document.currentScript.payload;
    document.open();
    const urls = [];
    const url = i => urls[i] ??= blobs[i] instanceof Blob
        ? URL.createObjectURL(blobs[i]) : location.href.split('?')[0] + '?frame=' + i;
    // Each nested document must mint URLs in its own opaque origin.
    if (blobs.includes(null)) {
        addEventListener('message', event => {
            const i = event.data?.index;
            if (event.origin !== 'null' || !Number.isInteger(i) || blobs[i] !== null || event.ports.length !== 1) return;
            const child = [...document.querySelectorAll('iframe')].find(f => f.contentWindow === event.source);
            if (child && child.src === urls[i]) channel.postMessage(event.data, event.ports);
        });
    }
    function relative(value) {
        if (typeof value !== 'string' || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(value)) return;
        try {
            const ref = new URL(value, 'https://preview.invalid/' + page);
            if (ref.origin === 'https://preview.invalid') return { path: decodeURIComponent(ref.pathname.slice(1)), hash: ref.hash };
        } catch {}
    }
    if (new URLSearchParams(location.search).has('frame')) {
        addEventListener('click', event => {
            const ref = relative(event.target.closest('a')?.getAttribute('href'));
            if (event.defaultPrevented || !ref || !/\.x?html?$/i.test(ref.path)) return;
            const next = new URL(location.href);
            next.searchParams.set('page', ref.path);
            next.hash = ref.hash;
            event.preventDefault();
            location.assign(next);
        });
    }
    // Game and author scripts also build image names at run time.
    if (images?.length) {
        const paths = new Map(images);
        const resolve = value => {
            const ref = relative(value);
            return ref && paths.has(ref.path) ? url(paths.get(ref.path)) + ref.hash : value;
        };
        const proto = HTMLImageElement.prototype;
        const src = Object.getOwnPropertyDescriptor(proto, 'src');
        Object.defineProperty(proto, 'src', { ...src, set(value) { src.set.call(this, resolve(value)); } });
        const set = proto.setAttribute;
        proto.setAttribute = function(key, value) {
            return set.call(this, key, /^src$/i.test(key) ? resolve(value) : value);
        };
    }
    document.write(html.replace(/exe-preview-asset:(\d+)/g, (original, i) => Object.hasOwn(blobs, i) ? url(i) : original));
    document.close();
    addEventListener('pagehide', () => { channel.close(); urls.forEach(u => URL.revokeObjectURL(u)); }, { once: true });
})();`;
