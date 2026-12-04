import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const rootHtmlPages = readdirSync(cwd)
    .filter((filePath) => filePath.endsWith('.html'))
    .sort();
const fixtureHtmlDirectory = path.join(cwd, 'tests', 'fixtures');
const fixtureHtmlPages = existsSync(fixtureHtmlDirectory)
    ? readdirSync(fixtureHtmlDirectory)
        .filter((filePath) => filePath.endsWith('.html'))
        .map((filePath) => path.join('tests', 'fixtures', filePath).replaceAll(path.sep, '/'))
        .sort()
    : [];
const checkedHtmlPages = [...rootHtmlPages, ...fixtureHtmlPages];
const maintainedPages = ['index.html', 'photo.html', 'cv.html', 'fly101.html'];
const legacyRedirectPages = ['about.html', 'projects.html', 'vision.html', 'thank-you.html'];
const failures = [];

function read(filePath) {
    return readFileSync(path.join(cwd, filePath), 'utf8');
}

function normalize(source) {
    return source.replace(/\s+/g, ' ').trim();
}

function record(filePath, message) {
    failures.push(`${filePath}: ${message}`);
}

function requireMatch(filePath, source, regex, message) {
    if (!regex.test(source)) {
        record(filePath, message);
    }
}

function countMatches(source, regex) {
    const matches = source.match(regex);
    return matches ? matches.length : 0;
}

function findTag(normalizedSource, regex) {
    const match = normalizedSource.match(regex);
    return match ? match[0] : '';
}

for (const filePath of checkedHtmlPages) {
    const source = read(filePath);
    const normalized = normalize(source);

    for (const match of source.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
        const resource = new URL(match[1], `https://grimgrimberg.github.io/${filePath}`);
        if (resource.origin !== 'https://grimgrimberg.github.io' || !resource.pathname.startsWith('/assets/')) {
            continue;
        }

        const assetPath = decodeURIComponent(resource.pathname.slice(1));
        if (!existsSync(path.join(cwd, assetPath))) {
            record(filePath, `referenced asset is missing: ${assetPath}`);
        }
    }

    requireMatch(filePath, normalized, /<meta[^>]+name=["']viewport["']/i, 'missing viewport meta tag');

    if (/href\s*=\s*["']#["']/i.test(normalized)) {
        record(filePath, 'contains href="#" placeholder links');
    }

    if (/href\s*=\s*["']javascript:/i.test(normalized)) {
        record(filePath, 'contains javascript: links');
    }

    if (/href\s*=\s*["'](?:mailto:|tel:|https?:\/\/(?:wa\.me|[^"']*whatsapp)|[^"']*calendar)/i.test(normalized)) {
        record(filePath, 'contains an email, phone, WhatsApp, or calendar contact link');
    }

    if (/<script\b[^>]+src=["']https?:\/\//i.test(normalized)) {
        record(filePath, 'contains a remote script dependency');
    }

    if (/<link\b[^>]+rel=["']stylesheet["'][^>]+href=["']https?:\/\//i.test(normalized)) {
        record(filePath, 'contains a remote stylesheet dependency');
    }

    const anchorTags = normalized.match(/<a\b[^>]*>/gi) ?? [];
    for (const anchorTag of anchorTags) {
        if (!/target=["']_blank["']/i.test(anchorTag)) {
            continue;
        }

        const relMatch = anchorTag.match(/\brel=["']([^"']+)["']/i);
        const relValue = relMatch ? relMatch[1].toLowerCase() : '';
        if (!relValue.includes('noopener') || !relValue.includes('noreferrer')) {
            record(filePath, 'target="_blank" link missing rel="noopener noreferrer"');
        }
    }
}

for (const filePath of maintainedPages) {
    const normalized = normalize(read(filePath));

    if (countMatches(normalized, /<link[^>]+href=["']assets\/css\/output\.css["'][^>]*>/gi) !== 1) {
        record(filePath, 'maintained page should include exactly one assets/css/output.css link');
    }

    if (/cdn\.tailwindcss\.com/i.test(normalized)) {
        record(filePath, 'maintained page should not load cdn.tailwindcss.com');
    }
}

for (const filePath of legacyRedirectPages) {
    const normalized = normalize(read(filePath));
    requireMatch(filePath, normalized, /<meta[^>]+http-equiv=["']refresh["'][^>]+url=index\.html#/i, 'legacy page should redirect into index.html');
    requireMatch(filePath, normalized, /<meta[^>]+name=["']robots["'][^>]+noindex/i, 'legacy redirect should be noindex');
}

requireMatch('404.html', normalize(read('404.html')), /href=["']\/assets\/css\/output\.css["']/i, '404 page must use root-absolute asset paths');

for (const filePath of ['index.html', 'photo.html']) {
    const normalized = normalize(read(filePath));
    const menuButton = findTag(normalized, /<button\b[^>]*id=["']mobile-menu-button["'][^>]*>/i);
    const closeButton = findTag(normalized, /<button\b[^>]*class=["'][^"']*\bmobile-menu-close\b[^"']*["'][^>]*>/i);

    if (!/\btouch-target\b/i.test(menuButton)) {
        record(filePath, `${filePath === 'index.html' ? 'homepage' : 'photo page'} mobile menu button should carry touch-target protection`);
    }

    if (!/\btouch-target\b/i.test(closeButton)) {
        record(filePath, `${filePath === 'index.html' ? 'homepage' : 'photo page'} drawer close button should carry touch-target protection`);
    }
}
requireMatch(
    'index.html',
    normalize(read('index.html')),
    /class=["'][^"']*\bfooter-link-list\b/i,
    'homepage footer should keep the footer-link-list class'
);
requireMatch(
    'photo.html',
    normalize(read('photo.html')),
    /class=["'][^"']*\bfooter-link-list\b/i,
    'photo footer should keep the footer-link-list class'
);

if (countMatches(normalize(read('index.html')), /\bfooter-social-link\b/g) < 3) {
    record('index.html', 'homepage footer social links should use footer-social-link sizing');
}

if (countMatches(normalize(read('photo.html')), /\bfooter-social-link\b/g) < 3) {
    record('photo.html', 'photo footer social links should use footer-social-link sizing');
}

if (countMatches(normalize(read('index.html')), /\bproject-action-link\b/g) < 3) {
    record('index.html', 'homepage project detail links should use project-action-link sizing');
}

if (failures.length > 0) {
    console.error('Site lint failed:\n');
    for (const failure of failures) {
        console.error(`- ${failure}`);
    }
    process.exit(1);
}

console.log('Site lint passed.');
