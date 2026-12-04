const { test, expect } = require('@playwright/test');

const DESKTOP_PROJECT = 'Desktop Chrome';
const LINKEDIN_PROFILE_URL = 'https://www.linkedin.com/in/yuval-grimberg-ai-robotics/';
const MOBILE_PROJECTS = new Set(['iPhone 12', 'Mobile Narrow 320']);
const MAINTAINED_PAGE_PATHS = ['/', '/photo.html'];
const NARROW_VIEWPORTS = [
    { width: 320, height: 568 },
    { width: 375, height: 844 },
    { width: 390, height: 844 }
];

function siteUrl(relativePath) {
    if (relativePath === 'index.html') {
        return '/';
    }

    return `/${relativePath}`;
}

async function fillContactForm(page, overrides = {}) {
    const fields = {
        name: 'Playwright Tester',
        organization: 'Example Robotics',
        message: 'This is an automated smoke test message.',
        ...overrides
    };

    await page.locator('.contact-composer summary').click();
    await page.locator('#contact-name').scrollIntoViewIfNeeded();
    await page.fill('#contact-name', fields.name);
    await page.fill('#contact-organization', fields.organization);
    await page.fill('#contact-message', fields.message);
    await page.click('#prepare-contact-draft');

    return fields;
}

async function openDrawer(page, pagePath, options = {}) {
    const relativePath = pagePath === '/' ? 'index.html' : pagePath.replace(/^\//, '');
    await page.goto(siteUrl(relativePath), { waitUntil: 'domcontentloaded' });

    if (options.scrollY) {
        await page.evaluate((scrollY) => window.scrollTo(0, scrollY), options.scrollY);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    }

    const button = page.locator('#mobile-menu-button');
    const menu = page.locator('#mobile-menu');
    const panel = page.locator('#mobile-menu-panel');

    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await button.click();
    await expect(menu).toBeVisible();
    await expect(panel).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');

    return { button, menu, panel };
}

async function expectTouchTarget(locator, label) {
    await locator.scrollIntoViewIfNeeded();
    await expect(locator, `${label} should be visible`).toBeVisible();

    const box = await locator.boundingBox();
    expect(box, `${label} should have a measurable bounding box`).not.toBeNull();
    expect(box.width, `${label} width should meet the 44px touch target minimum`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${label} height should meet the 44px touch target minimum`).toBeGreaterThanOrEqual(44);
}

async function submitCommand(page, command) {
    await page.fill('#command-input', command);
    await page.locator('#command-form button[type="submit"]').click();
}

test.describe('maintained smoke suite', () => {
    test('reconstruction loads only on request and releases the viewer on close or lab switch', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Checks both narrow widths in one run');
        const scene = '2026-04-24_d9_engineering_vehicle_between_taybeh_and_deir_siryan';
        const viewerBase = 'https://grimgrimberg.github.io/fpv-vggt-visual-geometry-lab/';
        const requests = [];
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        // Test the portfolio lifecycle without downloading the external scene's media.
        await page.route(viewerBase + '**', route => {
            requests.push(route.request().url());
            return route.fulfill({ contentType: 'text/html', body: '<title>Viewer fixture</title><p>Scene fixture</p>' });
        });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        for (const width of [508, 320]) {
            requests.length = 0;
            await page.setViewportSize({ width, height: width === 508 ? 642 : 568 });
            // Same URL + same hash is an in-page jump, not a load; leave first so each width gets a real fresh load.
            await page.goto('about:blank');
            await page.goto('/#reconstruction-lab', { waitUntil: 'networkidle' });
            const panel = page.locator('#reconstruction-lab');
            const iframe = panel.locator('iframe');
            const load = page.locator('#reconstruction-load');
            await expect(page.locator('[data-lab-mode="reconstruction"]')).toHaveAttribute('aria-pressed', 'true');
            await expect(iframe).toHaveCount(0);
            expect(requests).toEqual([]);
            await expect(page.locator('#lab-picker h2')).toBeInViewport();
            await expect(panel.getByRole('link', { name: 'Open full viewer' })).toHaveAttribute('href', viewerBase + '?scene=' + scene);
            await load.focus();
            await page.keyboard.press('Enter');
            await expect(iframe).toHaveAttribute('src', viewerBase + 'scenes/' + scene + '/seg01/index.html?embed=1');
            await expect(iframe).toHaveAttribute('title', /FPV reconstruction/);
            await expect(iframe).toHaveAttribute('allow', "autoplay 'none'");
            await expect.poll(() => requests.length).toBe(1);
            await page.locator('#reconstruction-close').click();
            await expect(iframe).toHaveCount(0);
            await expect(load).toBeFocused();
            for (const mode of ['drive', 'space', 'perception']) {
                await load.click();
                await page.locator('[data-lab-mode="' + mode + '"]').click();
                await expect(iframe).toHaveCount(0);
                await expect(panel).toBeHidden();
                await expect(page.locator(mode === 'drive' ? '#path-playground' : '#experiment-playground')).toBeVisible();
                if (mode !== 'drive') await expect(page.locator('#experiment-playground')).toHaveAttribute('aria-labelledby', mode === 'space' ? 'experiment-title' : 'perception-title');
                await page.locator('[data-lab-mode="reconstruction"]').click();
                await expect(page.locator('#path-play-toggle')).toHaveAttribute('aria-pressed', 'false');
                await expect(page.locator('#experiment-play')).toHaveAttribute('aria-pressed', 'false');
            }
            await expect(page.locator('.project-card').filter({ hasText: 'FPV Visual Geometry Lab' })).toContainText('Work in progress');
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
        }
        expect(errors).toEqual([]);
    });

    test('interactive state is explicit and survives layered overlays, double clicks and drafts', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'State contract runs once on desktop');
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        const html = page.locator('html');

        // docs/site/STATE.md: every machine is listed by PortfolioState.snapshot() and mirrored on <html>.
        const snapshot = await page.evaluate(() => window.PortfolioState.snapshot());
        for (const name of ['menu', 'palette', 'dialog', 'goose', 'clippy', 'helper', 'contact', 'profile-copy', 'hire', 'lab', 'reconstruction', 'lab-drive', 'lab-experiments', 'brain-lab']) {
            expect(snapshot, `machine ${name}`).toHaveProperty(name);
        }
        expect(snapshot).toMatchObject({ menu: 'closed', palette: 'closed', goose: 'idle', lab: 'drive', hire: 'robotics', contact: 'editing' });

        // Escape closes only the top overlay: the palette first, then the goose under it.
        // Any scroll ends a goose visit by design, so scroll first, then release it.
        const gooseButton = page.locator('#goose-terror-button');
        await gooseButton.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await gooseButton.click();
        await expect(html).toHaveAttribute('data-goose-state', 'loose');
        await page.keyboard.press('/');
        await expect(html).toHaveAttribute('data-palette-state', 'open');
        await expect(html).toHaveAttribute('data-overlay-top', 'palette');
        await page.keyboard.press('Escape');
        await expect(html).toHaveAttribute('data-palette-state', 'closed');
        await expect(html).toHaveAttribute('data-goose-state', 'loose');
        await page.keyboard.press('Escape');
        await expect(html).toHaveAttribute('data-goose-state', 'idle');
        await expect(html).not.toHaveAttribute('data-overlay-top', /.+/);

        await page.locator('[data-hire-role="ai"]').click();
        await expect(html).toHaveAttribute('data-hire-state', 'ai');
        await expect(page.locator('#hire-role-panel')).toHaveAttribute('aria-labelledby', 'hire-tab-ai');

        // The copy button resets after rapid clicks.
        const copyProfile = page.locator('#copy-profile-link');
        const baseLabel = (await copyProfile.innerText()).trim();
        await copyProfile.click();
        await copyProfile.click();
        await expect(copyProfile).toHaveText(baseLabel, { timeout: 5000 });
        await expect(html).toHaveAttribute('data-profile-copy-state', 'idle');

        // "Build another draft" returns to the form with what was typed.
        const fields = await fillContactForm(page, { name: 'State Tester' });
        await expect(html).toHaveAttribute('data-contact-state', 'drafted');
        await page.locator('#contact-edit-draft').click();
        await expect(html).toHaveAttribute('data-contact-state', 'editing');
        await expect(page.locator('#contact-name')).toHaveValue(fields.name);
        await expect(page.locator('#contact-name')).toBeFocused();

        await page.locator('[data-lab-mode="space"]').click();
        await expect(html).toHaveAttribute('data-lab-state', 'space');

        // Drawer: explicit states, Escape closes it, and a nav link leaves focus on the section it jumped to.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('#mobile-menu-button').click();
        await expect(html).toHaveAttribute('data-menu-state', 'open');
        await page.keyboard.press('Escape');
        await expect(html).toHaveAttribute('data-menu-state', 'closed');
        await page.locator('#mobile-menu-button').click();
        await expect(html).toHaveAttribute('data-menu-state', 'open');
        await page.locator('#mobile-menu .mobile-nav-link[href="#about"]').first().click();
        await expect(html).toHaveAttribute('data-menu-state', 'closed');
        await expect(page.locator('#about')).toBeFocused();

        expect(errors).toEqual([]);
    });

    test('connectome lab loads its data only on request and region switches work', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Lab lifecycle runs once on desktop');
        const errors = [];
        const dataRequests = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('request', (request) => {
            if (request.url().includes('fly-brain-points.bin')) dataRequests.push(request.url());
        });
        await page.goto('/', { waitUntil: 'networkidle' });
        await expect(page.locator('#brain-lab')).toBeHidden();
        expect(dataRequests).toEqual([]);

        await page.locator('[data-lab-mode="brain"]').click();
        await expect(page.locator('#brain-lab')).toBeVisible();
        await expect(page).toHaveURL(/#brain-lab$/);
        await expect.poll(() => dataRequests.length).toBe(1);
        const optic = page.locator('[data-brain-region="0"]');
        await expect(optic).toBeEnabled({ timeout: 15000 });
        await optic.click();
        await expect(optic).toHaveAttribute('aria-pressed', 'false');
        await page.locator('[data-lab-mode="drive"]').click();
        await expect(page.locator('#brain-lab')).toBeHidden();
        expect(errors).toEqual([]);
    });

    test('primary pages use local generated CSS instead of Tailwind CDN', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Static runtime check runs once on desktop');

        for (const target of ['index.html', 'photo.html', 'cv.html']) {
            await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });
            await expect(page.locator('script[src*="cdn.tailwindcss.com"]')).toHaveCount(0);
            await expect(page.locator('link[href="assets/css/output.css"]')).toHaveCount(1);
        }
    });

    test('primary page hero copy stays readable with the local CSS build', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Visual CSS smoke runs once on desktop');

        const heroChecks = [
            { target: 'index.html', selector: '#hero p.font-tech' },
            { target: 'photo.html', selector: 'main section:first-of-type p.font-tech' }
        ];

        for (const { target, selector } of heroChecks) {
            await page.goto(siteUrl(target), { waitUntil: 'domcontentloaded' });
            const color = await page.locator(selector).evaluate((element) => getComputedStyle(element).color);
            expect(color).not.toBe('rgb(0, 0, 0)');
        }
    });

    test('homepage loads, navigation works, and core homepage features still respond', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name === 'Mobile Narrow 320', '320px project is reserved for narrow layout regressions');

        const pageErrors = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));

        await page.addInitScript(() => {
            window.__copiedText = '';

            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {
                    writeText: async (text) => {
                        window.__copiedText = text;
                    }
                }
            });
        });

        await page.goto(siteUrl('index.html'), { waitUntil: 'domcontentloaded' });

        await expect(page.locator('#hire')).toContainText('Hire Me Command Center');
        await page.locator('[data-hire-role="ai"]').scrollIntoViewIfNeeded();
        await page.locator('[data-hire-role="ai"]').click();
        await expect(page.locator('#hire-role-title')).toHaveText('AI Tooling / Developer Tools');
        await expect(page.locator('#reviews')).toContainText('Epic Reviews');
        await expect(page.locator('#reviews')).toContainText('Ray Charles');
        await expect(page.locator('#reviews')).toContainText('Stephen Hawking');
        await expect(page.locator('#reviews')).toContainText('Doctor Strange');
        await expect(page.locator('#retro-games')).toContainText('Retro Classics');
        await expect(page.locator('#retro-games')).toContainText(/hosted game files/i);
        await expect(page.locator('#retro-games [data-game-source]')).toHaveCount(6);
        await expect(page.locator('#retro-games')).toContainText('Dangerous Dave');
        await expect(page.locator('#retro-games')).toContainText('SkyRoads');
        // Clippy is fetched lazily (idle on desktop, first Guide click on phones), so ask once, wait, then ask again.
        await page.locator('#clippy-guide-button').click();
        await page.waitForFunction(() => window.clippyLoaded === true && Boolean(window.clippyAgent), null, {
            timeout: 10000
        });
        await page.locator('#clippy-guide-button').click();
        await expect(page.locator('.clippy')).toBeVisible();
        await expect(page.locator('.clippy-balloon')).toContainText('I can guide');

        const commandButton = page.locator('#command-palette-button');
        await commandButton.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#command-palette')).toBeVisible();
        await expect(page.locator('#command-input')).toBeFocused();
        const commandChecks = [
            { command: 'repos --featured', expected: ['BGR_PathPlanning_Control', 'orbital-rendezvous-lqi'] },
            { command: 'hire ai', expected: ['AI Tooling / Developer Tools'] },
            { command: 'reviews', expected: ['Epic reviews'] },
            { command: 'roast yuval', expected: ['Roast mode'] },
            { command: 'cv', expected: ['Read the public CV'] }
        ];

        for (const { command, expected } of commandChecks) {
            await submitCommand(page, command);
            for (const text of expected) {
                await expect(page.locator('#command-output')).toContainText(text);
            }
        }

        await page.keyboard.press('Escape');
        await expect(page.locator('#command-palette')).toBeHidden();
        await expect(commandButton).toBeFocused();

        if (MOBILE_PROJECTS.has(testInfo.project.name)) {
            await page.locator('#contact').scrollIntoViewIfNeeded();
        } else {
            await page.locator('#desktop-nav a[href="#contact"]').click();
            await expect(page.locator('#contact')).toBeInViewport();
        }

        await page.click('#goose-talk');
        const gooseMascot = page.locator('[data-goose-mascot="true"]');
        await expect(gooseMascot).toBeAttached();
        await expect(gooseMascot).toHaveAttribute('src', /assets\/images\/desk-goose\.svg$/);
        await expect(page.locator('#goose-fun-zone')).toHaveAttribute('data-goose-ready', 'static');
        await expect(page.locator('#goose-wisdom')).not.toHaveText('');

        await page.click('#click-me-button');
        await expect(page.locator('#click-count')).toHaveText('(1)');
        await expect(page.locator('#click-message')).not.toHaveText('');

        await expect(page.locator('#contact a[href="cv.html"]')).toBeVisible();
        await expect(page.locator('#contact a[download]')).toHaveAttribute('href', 'assets/cv/yuval-grimberg-cv.zip');

        const fields = await fillContactForm(page);
        const success = page.locator('#contact-success');
        await expect(success).toBeVisible();
        const draftHeading = success.getByRole('heading', { name: 'Message Draft Ready' });
        await expect(draftHeading).toBeFocused();
        await expect(draftHeading).toBeInViewport();
        await expect(page.locator('#message-preview')).toContainText(fields.name);
        await expect(page.locator('#message-preview')).toContainText(fields.organization);
        await expect(success.getByRole('link', { name: 'Open LinkedIn' })).toHaveAttribute('href', LINKEDIN_PROFILE_URL);

        const copyButton = page.locator('#copy-message-draft');
        await copyButton.click();
        await expect(copyButton).toHaveText(/Copied!/);
        await expect.poll(() => page.evaluate(() => window.__copiedText)).toContain(fields.message);

        expect(pageErrors).toEqual([]);
    });

    test('direct contact, retro source, and goose controls work without external services', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Direct affordance regression runs once on desktop');

        await page.addInitScript(() => {
            window.__copiedText = '';
            window.__sourceClicks = [];
            window.localStorage.clear();

            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {
                    writeText: async (text) => {
                        window.__copiedText = text;
                    }
                }
            });

            HTMLAnchorElement.prototype.click = function () {
                window.__sourceClicks.push(this.href);
            };
        });

        await page.goto(siteUrl('index.html'), { waitUntil: 'domcontentloaded' });

        const directContact = page.locator('#contact').getByRole('link', { name: 'Message me on LinkedIn' });
        await expect(directContact).toHaveAttribute('href', LINKEDIN_PROFILE_URL);
        const copyProfileButton = page.locator('#copy-profile-link');
        await copyProfileButton.scrollIntoViewIfNeeded();
        await copyProfileButton.click();
        await expect(page.locator('#copy-profile-status')).toContainText('LinkedIn link copied');
        await expect.poll(() => page.evaluate(() => window.__copiedText)).toBe(LINKEDIN_PROFILE_URL);

        await page.getByRole('button', { name: 'Request Game' }).click();
        const nomination = page.getByRole('dialog', { name: 'Suggest a Retro Entry' });
        const nominationLink = nomination.getByRole('link', { name: 'Message on LinkedIn' });
        await expect(nominationLink).toHaveAttribute('href', LINKEDIN_PROFILE_URL);
        await expect(nominationLink).toHaveAttribute('target', '_blank');
        await nomination.getByRole('button', { name: 'Maybe Later' }).click();

        const gooseTerrorButton = page.locator('#goose-terror-button');
        await gooseTerrorButton.scrollIntoViewIfNeeded();
        await gooseTerrorButton.click();
        await expect(page.locator('#goose-terror-layer')).toHaveAttribute('data-goose-terror', 'active');
        await expect(gooseTerrorButton).toHaveAttribute('aria-pressed', 'true');
        await page.locator('#goose-terror-stop').click();
        await expect(page.locator('#goose-terror-layer')).toHaveCount(0);
        await expect(gooseTerrorButton).toHaveAttribute('aria-pressed', 'false');

        const sourceChecks = [
            {
                gameId: 'elastomania',
                heading: 'Elastomania',
                href: 'https://archive.org/details/elmav10'
            },
            {
                gameId: 'dave',
                heading: 'Dangerous Dave',
                href: 'https://www.old-games.org/games/dave'
            }
        ];

        for (const [index, source] of sourceChecks.entries()) {
            const sourceButton = page.locator(`[data-game-source="${source.gameId}"]`);
            await sourceButton.scrollIntoViewIfNeeded();
            await sourceButton.click();
            await expect(page.locator('#source-open-count')).toHaveText(String(index + 1));
            await expect.poll(() => page.evaluate(() => window.__sourceClicks.join('\n'))).toContain(source.href);

            const sourceModal = page.locator('body > .fixed').filter({ hasText: 'Opening the external source page' });
            await expect(sourceModal.getByRole('heading', { name: source.heading })).toBeVisible();
            await sourceModal.getByRole('button', { name: 'Got It' }).click();
            await expect(sourceModal).toHaveCount(0);
        }
    });

    test('contact copy falls back cleanly when navigator.clipboard is unavailable', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Clipboard fallback runs once on desktop');

        await page.addInitScript(() => {
            window.__fallbackCopiedText = '';

            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {
                    writeText: async () => {
                        throw new Error('clipboard denied');
                    }
                }
            });

            const originalExecCommand = Document.prototype.execCommand;
            Document.prototype.execCommand = function (command) {
                if (command === 'copy') {
                    const activeElement = document.activeElement;
                    window.__fallbackCopiedText =
                        activeElement && typeof activeElement.value === 'string' ? activeElement.value : '';
                    return true;
                }

                return originalExecCommand ? originalExecCommand.call(this, command) : false;
            };
        });

        await page.goto(siteUrl('index.html'), { waitUntil: 'domcontentloaded' });
        const fields = await fillContactForm(page, {
            name: 'Fallback Tester',
            organization: ''
        });

        const copyButton = page.locator('#copy-message-draft');
        await copyButton.click();
        await expect(copyButton).toHaveText(/Copied!/);
        await expect.poll(() => page.evaluate(() => window.__fallbackCopiedText)).toContain(fields.name);
        await expect(page.locator('#message-preview')).not.toContainText('Organization:');
    });

    test('mobile drawer works on the maintained pages for mobile projects', async ({ page }, testInfo) => {
        test.skip(!MOBILE_PROJECTS.has(testInfo.project.name), 'Mobile-only smoke');

        const viewportWidth = page.viewportSize().width;
        const closeStrategies = ['close-button', 'backdrop'];

        for (const [index, path] of MAINTAINED_PAGE_PATHS.entries()) {
            const drawer = await openDrawer(page, path);
            const panelBox = await drawer.panel.boundingBox();
            expect(panelBox).not.toBeNull();
            expect(panelBox.width).toBeLessThanOrEqual(viewportWidth - 56);
            await drawer.button.click();
            await expect(drawer.menu).toBeHidden();
            await drawer.button.click();
            await expect(drawer.menu).toBeVisible();

            if (closeStrategies[index] === 'close-button') {
                await page.locator('#mobile-menu-panel .mobile-menu-close').click();
            } else {
                await page.locator('#mobile-menu-backdrop').click({ position: { x: 10, y: 10 } });
            }

            await expect(drawer.menu).toBeHidden();
        }
    });

    test('critical mobile touch targets stay comfortably tappable on maintained pages', async ({ page }, testInfo) => {
        test.skip(!MOBILE_PROJECTS.has(testInfo.project.name), 'Mobile-only smoke');

        await page.goto(siteUrl('index.html'), { waitUntil: 'domcontentloaded' });
        await expectTouchTarget(page.locator('#mobile-menu-button'), 'homepage mobile menu button');
        await page.locator('#mobile-menu-button').click();
        await expectTouchTarget(page.locator('#mobile-menu-panel .mobile-menu-close'), 'homepage mobile menu close button');
        await page.locator('#mobile-menu-backdrop').click({ position: { x: 10, y: 10 } });
        await expectTouchTarget(page.locator('#goose-talk'), 'goose advice button');
        await expectTouchTarget(page.locator('#goose-terror-button'), 'goose terror button');
        await expectTouchTarget(page.locator('#click-me-button'), 'click counter button');
        await expectTouchTarget(page.getByRole('link', { name: 'Read my contribution' }), 'first project details link');
        await expectTouchTarget(page.getByRole('link', { name: 'Inspect the racing stack' }), 'BGR repository link');
        await expectTouchTarget(page.locator('footer').getByLabel('Open GitHub profile'), 'homepage footer GitHub link');
        await expectTouchTarget(page.locator('footer').getByRole('link', { name: 'About' }), 'homepage footer About link');

        await page.goto(siteUrl('photo.html'), { waitUntil: 'domcontentloaded' });
        await expectTouchTarget(page.locator('#mobile-menu-button'), 'photo page mobile menu button');
        await page.locator('#mobile-menu-button').click();
        await expectTouchTarget(page.locator('#mobile-menu-panel .mobile-menu-close'), 'photo page mobile menu close button');
        await page.locator('#mobile-menu-backdrop').click({ position: { x: 10, y: 10 } });
        await expectTouchTarget(page.locator('footer').getByLabel('Open GitHub profile'), 'photo page footer GitHub link');
        await expectTouchTarget(page.locator('footer').getByRole('link', { name: 'Home' }), 'photo page footer Home link');
    });

    test('drawer stays usable across narrow viewport states', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Viewport probe on desktop project only');

        const states = [
            { name: 'initial', scrollY: 0 },
            { name: 'scrolled', scrollY: 1400 }
        ];

        for (const viewport of NARROW_VIEWPORTS) {
            await page.setViewportSize(viewport);

            for (const path of MAINTAINED_PAGE_PATHS) {
                for (const state of states) {
                    const drawer = await openDrawer(page, path, { scrollY: state.scrollY });
                    const panelBox = await drawer.panel.boundingBox();

                    expect(panelBox, `${path} drawer panel should be measurable in ${state.name} state at ${viewport.width}px`).not.toBeNull();
                    expect(panelBox.width, `${path} drawer panel should leave a tappable gutter at ${viewport.width}px`).toBeLessThanOrEqual(viewport.width - 56);

                    if (state.name === 'initial') {
                        await page.locator('#mobile-menu-backdrop').click({ position: { x: 10, y: 10 } });
                        await expect(drawer.menu).toBeHidden();
                        continue;
                    }

                    const menuBox = await drawer.menu.boundingBox();

                    expect(menuBox, `${path} drawer overlay should be measurable after scrolling at ${viewport.width}px`).not.toBeNull();
                    expect(menuBox.height, `${path} drawer overlay should cover the viewport after scrolling at ${viewport.width}px`).toBeGreaterThanOrEqual(viewport.height - 1);
                    expect(panelBox.height, `${path} drawer panel should cover the viewport after scrolling at ${viewport.width}px`).toBeGreaterThanOrEqual(viewport.height - 1);

                    await drawer.button.click();
                    await expect(drawer.menu).toBeHidden();
                }
            }
        }
    });

    test('photo gallery initializes background and updates EXIF data', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== DESKTOP_PROJECT, 'Photo behavior smoke runs once on desktop');

        await page.goto(siteUrl('photo.html'), { waitUntil: 'domcontentloaded' });

        await expect(page.locator('#dynamic-bg')).toBeAttached();
        await expect.poll(async () => {
            return page.locator('#dynamic-bg').evaluate((element) => getComputedStyle(element).backgroundImage);
        }).toContain('DSC02477');
        await expect(page.locator('#exif-data')).toContainText('Sony a7 II');

        await page.evaluate(() => window.goToSlide(3));
        await expect.poll(async () => {
            return page.locator('#dynamic-bg').evaluate((element) => getComputedStyle(element).backgroundImage);
        }).toContain('DSC03675');
        await expect(page.locator('#exif-data')).toContainText('75mm');
        await expect(page.locator('#exif-data')).toContainText('1/800s');
    });
});
