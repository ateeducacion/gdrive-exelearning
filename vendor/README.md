# Drive reader dependencies

The two Drive readers run entirely in the browser. The PHP delivery package
is not required. The installed editor still owns its own editing and preview UI.

* `player/` contains the unmodified eXeLearning external-media 1.2.0-rc.2
  distribution (protocol 1) and verifier from
  [WordPress #1](https://github.com/ateeducacion/wp-exelearning/tree/d2bc6ea4d18807f4c0529070c968aab9ffab5652/assets/js/exe_external_media).
  Copy the four files together and review the pinned build hash in package.json
  when upgrading. Run `npm run verify:player`.
* `preview/` uses the browser utilities from
  [eXeLearning #55](https://github.com/ateeducacion/exelearning/tree/3e83b8585981a25411cf6bc9107c3e7eed830f8c/public/app/workarea/interface/elements/preview)
  under the project's AGPL license. Keep these differences when resyncing:
  omit the teacher query flag, inline escapeHtml from the same commit's
  missingAssetsNotice.js, keep only the child injector from previewExternalMedia
  and reserve its script path. Vite imports the child as text and runs only
  the host bundle in the app.

Run `npx playwright install chromium`, then build with dummy
VITE_GOOGLE_CLIENT_ID and VITE_GOOGLE_API_KEY values and run
`npm run test:viewer`. The tests intercept Google requests locally.
They cover the reader and transition to the editor shell, not editing or saving.
