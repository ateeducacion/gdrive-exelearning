# Drive reader dependencies

The two Drive readers run entirely in the browser. The PHP delivery package
is not required. The installed editor still owns its own editing and preview UI.

* `player/` contains the unmodified eXeLearning external-media 1.2.0-rc.3
  distribution (protocol 1) and verifier from
  [eXeLearning #55](https://github.com/ateeducacion/exelearning/tree/d7d78d97f03a555b5cc7aa2d1bc00a68ec42b091/public/app/common/exe_external_media/dist).
  Copy the four files together and review the pinned build hash in package.json
  when upgrading. Run `npm run verify:player`.
* `embedding/` contains two unmodified ES modules from
  [eXeLearning #55](https://github.com/ateeducacion/exelearning/tree/d7d78d97f03a555b5cc7aa2d1bc00a68ec42b091/public/app/embedding)
  under the project's AGPL license. The client handles editor messages and
  save confirmations. The optional reader includes fflate and its license.
  Drive supplies the player, opaque iframe and the editor root for assets.
  The TypeScript declarations describe the reader API used here.

To update those modules, check out the reviewed core revision and run
`make sync-preview EDITOR_SOURCE_DIR=../exelearning`. Update the source
reference here and in CI together. Run
`make verify-preview EDITOR_SOURCE_DIR=../exelearning` to compare the
files without modifying them. CI builds the test editor from that same
checkout. `make check-editor` checks the client, reader and player in an installed editor.
Release builds still use the version in `.editor-version`.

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
