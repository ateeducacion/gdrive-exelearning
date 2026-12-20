# Drive reader dependencies

The two Drive readers run entirely in the browser. The PHP delivery package
is not required. The installed editor still owns its own editing and preview UI.

* `player/` contains the unmodified eXeLearning external-media 1.2.0-rc.2
  distribution (protocol 1) and verifier from
  [WordPress #1](https://github.com/ateeducacion/wp-exelearning/tree/d2bc6ea4d18807f4c0529070c968aab9ffab5652/assets/js/exe_external_media).
  Copy the four files together and review the pinned build hash in package.json
  when upgrading. Run `npm run verify:player`.
* `workarea/` mirrors three unmodified browser modules from
  [eXeLearning #55](https://github.com/ateeducacion/exelearning/tree/fc6a1c0ea656fe4c010a1d3be32f495590c6c1a0/public/app/workarea)
  under the project's AGPL license. The shared loader owns the document
  channel and timeout. The resolver handles resources and injects the media
  child into documents, leaving iDevice fragments alone. Drive supplies
  the player and opens courses in learner mode.

To update those modules, check out the reviewed core revision and run
`make sync-preview EDITOR_SOURCE_DIR=../exelearning`. Update the source
reference here and in CI together. Run
`make verify-preview EDITOR_SOURCE_DIR=../exelearning` to compare the
files without modifying them. This source reference is independent of
the installed editor version.

## Standalone reader

Run `npm ci` and `npm run build:reader` to produce
`dist/reader/package-reader.js` for Omeka S Playground. This ES module
exports `readPackage` and `renderPackage` without the Drive app, editor or
Google APIs. The host supplies the sandboxed iframe, verified media host
and child, and the static editor root for shared assets. Call the returned
cleanup function before replacing the package. The app itself imports
the same TypeScript source directly.

## Browser tests

Install the editor with
`make download-editor EXELEARNING_EDITOR_REF="$(cat .editor-version)"`
or supply a compatible static build in `public/editor/`. Run
`npx playwright install chromium firefox webkit`, build with dummy
`VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY` values and run
`npm run test:viewer` for Chromium. Run `node tests/viewer.mjs firefox`
and `node tests/viewer.mjs webkit` on the same build. Google requests
are intercepted locally. Tests cover
both readers, import cancellation, the save shortcut and a create, save
and reopen round trip with the installed editor.
