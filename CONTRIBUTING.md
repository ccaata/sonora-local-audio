# Contributing

## Local development

1. Install Node.js 22.12 or newer.
2. Run the setup script for your operating system.
3. Start the app with `npm run dev`.
4. Before opening a pull request, run:

```bash
npm run doctor
npm run check
```

Do not commit `.runtime`, `downloads`, `dist`, or `node_modules`.

## Pull requests

- keep the server bound exclusively to `127.0.0.1`;
- validate URLs on the backend, not only in the UI;
- do not add automatic browser-cookie or session extraction;
- test the interface at 375 px, 768 px, and 1440 px when changing CSS;
- document the checks you ran and anything you could not verify.

Use the app and test data only with content you own, license, or are authorized to download.
