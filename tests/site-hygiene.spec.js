const { test, expect } = require('@playwright/test');

const CHECKED_HTML_PAGES = [
    'index.html',
    'photo.html',
    'cv.html',
    'fly101.html',
    '404.html',
    'tests/fixtures/mobile-nav-test.html'
];

const LEGACY_REDIRECTS = {
    'about.html': '#about',
    'projects.html': '#projects',
    'vision.html': '#about',
    'thank-you.html': '#contact'
};

function siteUrl(relativePath) {
    if (relativePath === 'index.html') {
        return '/';
    }

    return `/${relativePath}`;
}

test.describe('site hygiene', () => {
    test('public pages advertise readable Markdown with JavaScript disabled', async ({ browser, baseURL }) => {
        const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
        try {
            const page = await context.newPage();
            const pages = [
                ['/', '/index.md'],
                ['/fly101.html', '/fly101.md'],
                ['/photo.html', '/photo.md']
            ];
            const guide = await context.request.get('/llms.txt');
            expect(guide.status()).toBe(200);
            const guideText = await guide.text();
            expect(guideText).toMatch(/^# Yuval Grimberg/);

            for (const [htmlPath, markdownPath] of pages) {
                const response = await page.goto(htmlPath);
                expect(response.status()).toBe(200);
                await expect(page.locator('main h1')).toBeVisible();
                await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
                    'href', `https://grimgrimberg.github.io${htmlPath}`
                );
                await expect(page.locator('link[rel="alternate"][type="text/markdown"]')).toHaveAttribute(
                    'href', markdownPath
                );
                const markdown = await context.request.get(markdownPath);
                expect(markdown.status()).toBe(200);
                const text = await markdown.text();
                const frontmatter = /^---\r?\n([\s\S]+?)\r?\n---\r?\n\r?\n# [^\r\n]+/.exec(text);
                expect(frontmatter, `${markdownPath} should have metadata followed by a heading`).not.toBeNull();
                expect(frontmatter[1]).toMatch(/^title: "[^"\r\n]+"/m);
                expect(frontmatter[1]).toMatch(/^description: "[^"\r\n]+"/m);
                expect(frontmatter[1]).toContain(`canonical: "https://grimgrimberg.github.io${htmlPath}"`);
                expect(guideText).toContain(`https://grimgrimberg.github.io${markdownPath}`);
            }

            await page.goto('/');
            await expect(page.locator('h1, h2, h3, h4, h5, h6').first()).toHaveText(/Yuval\s+Grimberg/);
            await expect(page.locator('meta[name="robots"][content*="noindex" i]')).toHaveCount(0);

            const cv = await page.goto('/cv.html');
            expect(cv.status()).toBe(200);
            await expect(page.locator('main h1')).toBeVisible();
            await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
            await expect(page.locator('link[rel="alternate"][type="text/markdown"]')).toHaveCount(0);
            expect(guideText).toContain('https://grimgrimberg.github.io/cv.html');
            const sitemap = await context.request.get('/sitemap.xml');
            expect(sitemap.ok()).toBeTruthy();
            const sitemapText = await sitemap.text();
            expect(sitemapText).toContain('<loc>https://grimgrimberg.github.io/</loc>');
            expect(sitemapText).not.toContain('/cv.html');
        } finally {
            await context.close();
        }
    });

    test('homepage only downloads the selected simulation when needed', async ({ page }) => {
        const scripts = [];
        page.on('request', request => {
            scripts.push(new URL(request.url()).pathname);
        });
        await page.goto('/');
        // Give the previous idle timer enough time to fire if it is reintroduced.
        await page.waitForTimeout(4500);
        expect(scripts).not.toContain('/assets/vendor/three/three.module.min.js');
        expect(scripts).not.toContain('/assets/js/path-playground.js');
        expect(scripts).not.toContain('/assets/js/lab-experiments.js');

        await page.locator('#lab-picker').scrollIntoViewIfNeeded();
        await expect(page.locator('html')).toHaveAttribute('data-lab-drive-state', 'ready');
        expect(scripts).toContain('/assets/js/path-playground.js');
        expect(scripts).not.toContain('/assets/js/lab-experiments.js');

        await page.locator('[data-lab-mode="perception"]').click();
        await expect(page.locator('#experiment-playground')).toHaveAttribute('aria-labelledby', 'perception-title');
        await expect(page.locator('html')).toHaveAttribute('data-lab-experiments-state', 'ready');
        expect(scripts).toContain('/assets/js/lab-experiments.js');
    });

    test('mobile links deep inside the driving lab still load it', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/#path-play-toggle');
        await expect(page.locator('#path-play-toggle')).toBeInViewport();
        await expect(page.locator('html')).toHaveAttribute('data-lab-drive-state', 'ready');
        await expect(page.locator('html')).toHaveAttribute('data-lab-experiments-state', 'idle');
    });

    test('checked html pages avoid horizontal overflow at mobile widths', async ({ page }) => {
        const widths = [
            { width: 320, height: 568 },
            { width: 375, height: 812 },
            { width: 390, height: 844 }
        ];

        for (const viewport of widths) {
            await page.setViewportSize(viewport);

            for (const target of CHECKED_HTML_PAGES) {
                await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });
                const overflow = await page.evaluate(() => ({
                    documentWidth: document.documentElement.scrollWidth,
                    viewportWidth: window.innerWidth
                }));

                expect(
                    overflow.documentWidth,
                    `${target} should not overflow horizontally at ${viewport.width}px`
                ).toBeLessThanOrEqual(overflow.viewportWidth + 1);
            }
        }
    });

    test('checked html pages load without blocking mobile runtime errors', async ({ page }) => {
        const failures = [];

        page.on('pageerror', (error) => {
            failures.push(`pageerror: ${error.message}`);
        });

        page.on('console', (message) => {
            if (message.type() === 'error') {
                failures.push(`console error: ${message.text()}`);
            }
        });

        await page.setViewportSize({ width: 390, height: 844 });

        for (const target of CHECKED_HTML_PAGES) {
            failures.length = 0;
            await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });

            expect(failures, `${target} should not emit blocking errors on mobile`).toEqual([]);
        }
    });

    test('fallback mobile navigation preserves literal link labels', async ({ page, baseURL }) => {
        const homepage = new URL('/', baseURL).href;
        await page.route(homepage, async (route) => {
            const response = await route.fetch();
            const html = (await response.text())
                .replace('class="nav-main-link">Work</a>', 'class="nav-main-link">Work &amp;lt; sample</a>')
                .replace(/(<ul[^>]+id="mobile-nav-list"[^>]*>)[\s\S]*?(<\/ul>)/, '$1$2');
            await route.fulfill({ response, body: html });
        });

        await page.goto(homepage);
        await expect(page.locator('#mobile-nav-list a[href="#projects"]')).toHaveText('Work &lt; sample');
    });

    test('maintained pages keep skip links connected to the main landmark', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });

        for (const target of ['index.html', 'photo.html']) {
            await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });
            await page.keyboard.press('Tab');

            const skipLink = page.locator('.skip-link');
            await expect(skipLink, `${target} should expose a keyboard-first skip link`).toBeFocused();
            await skipLink.click();

            await expect(page.locator('#main-content'), `${target} should keep the main landmark reachable`).toBeInViewport();
            await expect(page.locator('#main-content'), `${target} skip link should move keyboard focus into main`).toBeFocused();
            await expect(page, `${target} skip link should update the URL hash`).toHaveURL(/#main-content$/);
        }
    });

    test('legacy pages redirect into the matching homepage section', async ({ page }) => {
        for (const [legacyPage, hash] of Object.entries(LEGACY_REDIRECTS)) {
            await page.goto(siteUrl(legacyPage));
            await page.waitForURL((url) => url.pathname.endsWith('/index.html') && url.hash === hash);
        }
    });

    test('homepage keeps the public surface privacy-hardened', async ({ page }) => {
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        await expect(page.locator('script[src^="https://"]')).toHaveCount(0);
        await expect(page.locator('[onclick], [onload], [onerror], [onmouseover]')).toHaveCount(0);
        await expect(page.locator('a[href^="tel:"], a[href*="wa.me"], a[href*="whatsapp"], a[href*="calendar"]')).toHaveCount(0);
        await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
        const cvDownload = page.locator('#contact a[download]');
        await expect(cvDownload).toHaveAttribute('href', 'assets/cv/yuval-grimberg-cv.zip');
        const archive = await page.request.get('/assets/cv/yuval-grimberg-cv.zip');
        expect(archive.ok()).toBeTruthy();
        expect((await archive.body()).subarray(0, 4)).toEqual(Buffer.from('504b0304', 'hex'));

        const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
        expect(csp).toContain("script-src 'self'");
        expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");

        const referrer = await page.locator('meta[name="referrer"]').getAttribute('content');
        expect(referrer).toBe('no-referrer');
    });

    test('checked html pages avoid remote scripts and stylesheets', async ({ page }) => {
        for (const target of CHECKED_HTML_PAGES) {
            await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });
            await expect(
                page.locator('script[src^="https://"], link[rel="stylesheet"][href^="https://"]'),
                `${target} should not depend on remote runtime or stylesheet assets`
            ).toHaveCount(0);
        }
    });
});
