import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright';
import { preview } from 'vite';

const archive = Buffer.from(
  zipSync({
    'index.html':
      strToU8(`<html><head><script src="theme/init.js"></script></head>
    <body><a href="html/next.html?q=test#end">Next</a>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe></body></html>`),
    'theme/init.js': strToU8(
      'document.title = window.origin + ":" + location.search.includes("exe-teacher")',
    ),
    'html/next.html':
      strToU8(`<html><head><link rel="stylesheet" href="../theme/style.css"></head>
    <body><a id="end" href="../files/example.txt">Attachment</a>
    <a href="../index.html">Home</a></body></html>`),
    'theme/style.css': strToU8('a { color: rgb(10, 20, 30) }'),
    'files/example.txt': strToU8('example'),
  }),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  for (const route of ['view', 'open']) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    let body = archive;
    const errors = [];
    const auth = [];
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
      if (url.searchParams.get('alt') === 'media')
        return request.fulfill({ body });
      return request.fulfill({
        json: {
          id: 'file123456789',
          name: 'Lesson.elpx',
          hasThumbnail: true,
          mimeType: 'application/vnd.exelearning.elpx',
          capabilities: { canEdit: true, canDownload: true },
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
    assert.equal(await frame.locator('iframe[src*="youtube.com"]').count(), 0);
    await frame.getByRole('button').first().waitFor();
    await frame.getByText('Next').click();
    const attachment = frame.getByText('Attachment');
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
    if (route === 'view') {
      body = await readFile('public/templates/blank.elpx');
      await page.reload();
      await frame.locator('h1.page-title').waitFor();
      assert.equal(
        await frame.locator('h1.page-title').textContent(),
        'New page',
      );
    } else {
      await page.locator('#edit-file').click();
      await page.locator('.editor-frame').waitFor({ state: 'attached' });
      assert.equal(await page.locator('.viewer-frame').count(), 0);
      assert.equal(auth.length, 2);
    }
    assert.deepEqual(errors, []);
    console.log(route, 'passed');
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
