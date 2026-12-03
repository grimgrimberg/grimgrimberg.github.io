# Setup Instructions

## Purpose

This is a static GitHub Pages site. The maintained content pages are `index.html`, `photo.html`, `cv.html`, and `fly101.html`. GitHub Pages uses `404.html` for missing routes.

## Quick Start

Follow the [local development steps](../../README.md#local-development) in the repository README.

## Optional CSS Build

```bash
npm run build
```

Use this when you change Tailwind classes, theme tokens, or shared site styles. The primary pages now load the generated local CSS directly.

## Testing

[Install Playwright Chromium](../../README.md#commands) before running the browser checks.

```bash
npm run lint
npm run test:models
npm test
```

- `npm run lint` runs the repo-specific static and runtime hygiene checks.
- `npm run test:models` checks the lab simulation models in plain Node.
- `npm test` runs the maintained Playwright smoke matrix aimed at the current live pages, not a broad cross-device lab.
- `.github/workflows/site-checks.yml` runs all of the above, plus a check that `output.css` matches `styles.css`, on pushes to `dev` and on pull requests.

## Branching

Create review branches from `dev`. Site checks deploys the public artifact from `dev` after the checks pass.

## Legacy Pages

`about.html`, `projects.html`, `vision.html`, and `thank-you.html` are tiny `noindex` redirect pages into the matching homepage section, so old links still land somewhere useful. Local harness pages live under `tests/fixtures/`.
