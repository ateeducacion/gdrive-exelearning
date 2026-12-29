import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { chromium, firefox, webkit } from 'playwright';
import { preview } from 'vite';
import { readPackage, renderPackage } from '../vendor/embedding/package-reader.min.js';

const archive = Buffer.from(
  zipSync({
    'index.html':
      strToU8(`<html><head><script src="theme/init.js"></script></head>
    <body><a href="html/next.html?q=test&exe-teacher=1#end">Next</a>
    <button onclick="parent.postMessage({type:'exe-download-elpx'},'*')">Original</button>
    <video src="files/clip.mp4" preload="none"></video>
    <div data-idevice-path="idevices/form/" data-idevice-template="form.html"></div>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe></body></html>`),
    'idevices/form/form.html': strToU8('<div>{content}</div>'),
    'theme/init.js': strToU8(
      'document.title = window.origin + ":" + location.search.includes("exe-teacher")',
    ),
    'html/next.html':
      strToU8(`<html><head><link rel="stylesheet" href="../theme/style.css"></head>
    <body><a id="end" href="../files/example.txt">Attachment</a>
    <a href="../index.html">Home</a></body></html>`),
    'theme/style.css': strToU8('a { color: rgb(10, 20, 30) }'),
    'files/example.txt': strToU8('example'),
    'files/clip.mp4': strToU8('fixture'),
  }),
);
// The standalone module is also consumed by Omeka S Playground.
assert.equal(typeof renderPackage, 'function');
const { entries } = await readPackage(Uint8Array.from(archive).buffer);
assert.equal(new TextDecoder().decode(entries.get('files/example.txt')), 'example');

// Keep imports and saves pending until the test replies. Exercise the real
// keyboard bridge in the editor shell, including its initial blank document.
const editorHtml = `<!doctype html><body tabindex="0"><script>
  window.requests = [];
  window.confirmed = [];
  window.reply = (type, requestId, fields) =>
    parent.postMessage({ type, requestId, ...fields }, window.origin);
  addEventListener('message', ({ data }) => {
    if (data.type === 'OPEN_FILE') {
      window.openId = data.requestId;
      reply('OPEN_FILE_SUCCESS', 'stale');
      document.body.textContent = 'Importing';
    } else if (data.type === 'REQUEST_SAVE') {
      requests.push(data.requestId);
      window.confirmSave = data.data?.confirmSave;
      document.body.textContent = 'Exporting ' + requests.length;
    } else if (data.type === 'CONFIRM_SAVE') {
      confirmed.push(data.requestId);
      if (window.confirmError) return reply('CONFIRM_SAVE_ERROR', data.requestId);
      reply('STATE', 'old', { isDirty: false });
      reply('STATE', data.requestId, { isDirty: window.newer === true });
    }
  });
  reply('EXELEARNING_READY', undefined, { capabilities: ['CONFIRM_SAVE'] });
  reply('DOCUMENT_LOADED', undefined, { projectImported: false });
</script></body>`;

const engine = process.argv[2] ?? 'chromium';
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  executablePath: engine === 'chromium' ? process.env.CHROMIUM_PATH : undefined,
});
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  for (const route of ['view', 'open']) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    let body = archive;
    const errors = [];
    const auth = [];
    const uploads = [];
    const writes = [];
    let canEdit = true;
    let headRevisionId = '1';
    let fail = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https:/, async request => {
      const url = new URL(request.request().url());
      if (url.hostname === 'accounts.google.com') {
        return request.fulfill({
          contentType: 'text/javascript',
          body: `window.google={accounts:{oauth2:{
          initTokenClient(){return {requestAccessToken(){this.callback({access_token:'fixture',expires_in:3600})}}}
        }}}`,
        });
      }
      if (url.hostname !== 'www.googleapis.com') return request.abort();
      auth.push(request.request().headers().authorization);
      if (url.searchParams.has('q'))
        return request.fulfill({ json: { files: [] } });
      const upload = url.searchParams.get('uploadType');
      if (request.request().method() !== 'GET') writes.push(url.pathname);
      if (upload === 'media' && fail)
        return request.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } });
      if (upload === 'media') {
        uploads.push(request.request().postDataBuffer());
      }
      if (url.searchParams.get('alt') === 'media')
        return request.fulfill({ body });
      const copy = url.pathname.endsWith('/copy123456789') ||
        (upload === 'multipart' && headRevisionId === '2');
      return request.fulfill({
        json: {
          id: copy ? 'copy123456789' : 'file123456789',
          name: copy ? 'Lesson copy.elpx' : 'Lesson.elpx',
          headRevisionId,
          hasThumbnail: false,
          mimeType: 'application/zip',
          capabilities: { canEdit, canDownload: true },
        },
      });
    });
    await page.goto(
      server.resolvedUrls.local[0] + route + '/?fileId=file123456789&hl=en',
    );
    const frame = page.frameLocator('.viewer-frame');
    await frame.getByText('Next').waitFor();
    assert.deepEqual(
      auth,
      Array(2).fill(route === 'view' ? undefined : 'Bearer fixture'),
    );
    assert.equal(await frame.locator('title').textContent(), 'null:false');
    assert.match(await frame.locator('video').getAttribute('src'), /^blob:/);
    const original = page.waitForEvent('download');
    await frame.getByText('Original').click();
    assert.deepEqual(await readFile(await (await original).path()), archive);
    const template = frame.locator('[data-idevice-template]');
    assert.equal(
      await template.getAttribute('data-idevice-template'),
      '<div>{content}</div>',
    );
    assert.equal(await frame.locator('iframe[src*="youtube.com"]').count(), 0);
    await frame.getByRole('button').first().waitFor();
    await frame.getByText('Next').click();
    const attachment = frame.getByText('Attachment');
    assert.equal(await attachment.evaluate(() => location.search), '?q=test');
    assert.equal(
      await attachment.evaluate(a => getComputedStyle(a).color),
      'rgb(10, 20, 30)',
    );
    const download = page.waitForEvent('download');
    await attachment.click();
    assert.equal(
      await readFile(await (await download).path(), 'utf8'),
      'example',
    );
    await frame.getByText('Home').click();
    await frame.getByText('Next').waitFor();
    assert.deepEqual(writes, []);
    if (route === 'view') {
      body = await readFile('public/templates/blank.elpx');
      await page.reload();
      await frame.locator('h1.page-title').waitFor();
      assert.equal(
        await frame.locator('h1.page-title').textContent(),
        'New page',
      );
    } else {
      await page.route('**/editor/index.html', request =>
        request.fulfill({ contentType: 'text/html', body: editorHtml }),
      );
      await page.evaluate(() => localStorage.setItem('another-project', 'retained'));
      await page.locator('#edit-file').click();
      await page.locator('.editor-frame').waitFor({ state: 'attached' });
      assert.equal(await page.locator('.viewer-frame').count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('another-project')), 'retained');
      assert.equal(auth.length, 2);
      const editor = page.frameLocator('.editor-frame').locator('body');
      const save = page.locator('#save-drive');
      await editor.filter({ hasText: 'Importing' }).waitFor();
      await editor.press('Control+s');
      await editor.evaluate(() =>
        reply('OPEN_FILE_ERROR', openId, { error: 'Import cancelled' }),
      );
      await page.locator('#status[data-kind="error"]')
        .filter({ hasText: 'Import cancelled' })
        .waitFor();
      assert(await save.isDisabled());
      assert.equal(await page.locator('.editor-frame').count(), 0);
      assert.equal(await page.locator('.saving-modal--visible').count(), 0);

      assert.deepEqual(writes, []);
      const editUrl = page.url();
      const warns = () => page.evaluate(() =>
        !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      canEdit = false;
      await page.goto(editUrl);
      await editor.filter({ hasText: 'Importing' }).waitFor();
      await editor.evaluate(() => reply('EXELEARNING_EVENT', null, { event: 'PROJECT_DIRTY' }));
      await editor.evaluate(() => reply('OPEN_FILE_SUCCESS', openId));
      await page.locator('#status[data-kind="warning"]').waitFor();
      assert(!(await warns()));
      // Older editors bind a local download even when Save is hidden.
      await editor.evaluate(() => {
        addEventListener('keydown', e => {
          if (e.key === 's') window.localSave = true;
        }, true);
      });
      await editor.press('ControlOrMeta+s');
      assert.equal(await editor.evaluate(() => window.localSave), undefined);
      assert(await save.isDisabled());
      assert.equal(await editor.evaluate(() => requests.length), 0);
      assert.deepEqual(writes, []);
      canEdit = true;

      await page.goto(server.resolvedUrls.local[0] + 'create/?hl=en');
      await editor.filter({ hasText: 'Importing' }).waitFor();
      // A theme can be installed before the editor acknowledges OPEN_FILE.
      await editor.evaluate(() => reply('EXELEARNING_EVENT', null, { event: 'PROJECT_DIRTY' }));
      await editor.press('Meta+s');
      assert(await save.isDisabled());
      await editor.evaluate(() => reply('OPEN_FILE_SUCCESS', openId));
      await page.locator('#save-drive:enabled').waitFor();
      assert(await warns());
      assert.equal(await page.locator('#status').getAttribute('data-kind'), 'warning');
      await editor.press('Control+s');
      await editor.filter({ hasText: 'Exporting' }).waitFor();
      assert(await save.isDisabled());
      await editor.press('Control+s');
      await editor.evaluate(() =>
        reply('SAVE_FILE', requests[0], {
          bytes: new Uint8Array([1, 2, 3]).buffer,
        }),
      );
      await page.locator('#status[data-kind="success"]').waitFor();
      assert.equal(await editor.evaluate(() => requests.length), 1);
      assert.deepEqual(uploads, [Buffer.from([1, 2, 3])]);

      assert(await editor.evaluate(() => confirmSave && confirmed[0] === requests[0]));
      assert(!(await warns()));

      // Reject empty exports, failed writes and cancelled copies without acknowledging them.
      const submit = async (count, size = 3) => {
        await save.click();
        await editor.filter({ hasText: 'Exporting ' + count }).waitFor();
        await editor.evaluate((_, size) => {
          reply('SAVE_FILE', 'old', { bytes: new ArrayBuffer(1) });
          reply('SAVE_FILE', requests.at(-1), { bytes: new ArrayBuffer(size) });
        }, size);
      };
      await editor.evaluate(() => reply('EXELEARNING_EVENT', null, { event: 'PROJECT_DIRTY' }));
      await page.locator('#status[data-kind="warning"]').waitFor();
      await submit(2, 0);
      await page.locator('.saving-modal__close').click();
      fail = true;
      await submit(3);
      await page.locator('.saving-modal__close').click();
      fail = false;
      headRevisionId = '2';
      await submit(4); // Playwright dismisses both dialogs.
      await page.locator('#save-drive:enabled').waitFor();
      assert.equal(uploads.length, 1);
      assert.equal(await editor.evaluate(() => confirmed.length), 1);
      assert(await warns());

      const copyStart = writes.length;
      await editor.evaluate(() => { window.newer = true; });
      page.once('dialog', async dialog => {
        page.once('dialog', second => second.accept());
        await dialog.dismiss();
      });
      await submit(5);
      await page.locator('#save-drive:enabled').waitFor();
      assert.equal(await editor.evaluate(() => confirmed[1] === requests[4]), true);
      assert(await warns());
      assert.equal(new URL(page.url()).searchParams.get('fileId'), 'copy123456789');
      assert.equal(await page.locator('#editor-filename').textContent(), 'Lesson copy.elpx');
      await editor.evaluate(() => { window.newer = false; });
      await submit(6);
      await page.locator('#status[data-kind="success"]').waitFor();
      assert.equal(await warns(), false);
      assert.equal(uploads.length, 2);
      assert(writes.slice(copyStart).some(path => path.endsWith('/copy123456789')));
      assert(!writes.slice(copyStart).some(path => path.endsWith('/file123456789')));
      // Drive accepted the bytes. A missing editor acknowledgement must not repeat the upload.
      await editor.evaluate(() => { window.confirmError = true; });
      await submit(7);
      await page.locator('#save-drive:enabled').waitFor();
      await page.locator('#status[data-kind="warning"]').waitFor();
      assert.equal(uploads.length, 3);
      assert(await warns());
      assert.equal(await page.locator('.saving-modal--visible').count(), 0);
      await editor.evaluate(() => reply('EXELEARNING_READY'));
      await page.locator('#save-drive:disabled').waitFor();
      await editor.press('Control+s');
      assert.equal(uploads.length, 3);
      headRevisionId = '1';
      uploads.length = 0;
      // Exercise the installed editor's native save path with the shipped template.
      await page.unroute('**/editor/index.html');
      page.setDefaultTimeout(45000);
      await page.goto(server.resolvedUrls.local[0] + 'create/?hl=en');
      await page.locator('#save-drive:enabled').waitFor();
      const downloads = [];
      page.on('download', file => downloads.push(file.suggestedFilename()));
      const stored = page.waitForResponse(/uploadType=media/);
      await page.frameLocator('.editor-frame').locator('#head-bottom-preview').press('ControlOrMeta+s');
      await stored;
      await page.locator('#status[data-kind="success"]').waitFor();
      assert.deepEqual(downloads, []);
      assert.equal(uploads.length, 1);
      body = uploads[0];
      await page.goto(
        server.resolvedUrls.local[0] + 'open/?fileId=file123456789&hl=en',
      );
      await frame.locator('.page-title')
        .filter({ hasText: 'New page' })
        .first()
        .waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(route, 'passed');
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
