# Drive reader dependencies

The two Drive readers run entirely in the browser. The PHP delivery package
is not required. The installed editor still owns its own editing and preview UI.

* `player/` contains the unmodified eXeLearning external-media 1.2.0-rc.2
  distribution (protocol 1) and verifier from
  [WordPress #1](https://github.com/ateeducacion/wp-exelearning/tree/d2bc6ea4d18807f4c0529070c968aab9ffab5652/assets/js/exe_external_media).
  Copy the four files together and review the pinned build hash in package.json
  when upgrading. Run `npm run verify:player`.
* `preview/` uses the browser utilities from
  [eXeLearning #55](https://github.com/ateeducacion/exelearning/tree/ece9fd3d4eb606e1705ad79b9c789fde6494951c/public/app/workarea/interface/elements/preview)
  under the project's AGPL license. Keep these differences when resyncing:
  accept teacher mode only from the host (always off in Drive),
  inline escapeHtml from the same commit's
  missingAssetsNotice.js, keep only the child injector from previewExternalMedia
  and reserve its script path. Skip the player tag in iDevice templates.
  Vite imports the child as text and runs only the host bundle in the app.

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
`npx playwright install chromium`, build with dummy
`VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY` values and run
`npm run test:viewer`. Google requests are intercepted locally. Tests cover
both readers, import cancellation, the save shortcut and a create, save
and reopen round trip with the installed editor.
