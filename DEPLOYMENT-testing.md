# Deploy Wortnebel V4.2.3 to `testing`

1. Run the tests with Node.js 18 or newer: `npm test`.
2. Extract `Wortnebel_V4.2.3_testing.zip`.
3. Copy the extracted files to the root of the `testing` branch repository. Include `data/` and the application assets; do not include personal vocabulary backups. The archive intentionally omits `CNAME` so the production custom domain is not assigned to the testing deployment.
4. Commit and push the changes to the `testing` branch only.
5. In GitHub Pages settings, select the `testing` branch and its repository root as the publishing source.
6. Open the published testing site and verify it on desktop and a mobile browser.

Do not merge or deploy this package to `main` as part of these steps. The app keeps learning data in each user's browser; updating the site does not require deleting local storage.
