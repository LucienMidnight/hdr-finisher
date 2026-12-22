// Check repository contracts that individual linters cannot see. No network or app startup.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { posix: path, resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');

process.chdir(resolve(__dirname, '../..'));
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const paths = new Set();
const folded = new Map();
const problems = new Set();
const report = message => problems.add(message);
for (const file of files) {
  for (let p = file; p !== '.' && !paths.has(p); p = path.dirname(p)) {
    paths.add(p);
    const key = p.normalize('NFC').toLowerCase();
    if (folded.has(key)) report(`Path collision: ${p} and ${folded.get(key)}`);
    folded.set(key, p);
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)|[. ]$|[<>:"\\|?*]/i.test(path.basename(p))) report(`Windows path: ${p}`);
  }
}
const read = file => fs.readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
for (const dir of ['codebase', 'codebase/desktop', 'packaging/flatpak/npm']) {
  const manifest = json(dir + '/package.json');
  const lock = json(dir + '/package-lock.json');
  const root = lock.packages[''];
  for (const field of ['name', 'version', 'dependencies', 'devDependencies', 'optionalDependencies']) {
    if (!isDeepStrictEqual(manifest[field], root[field])) report(`${dir}: stale lockfile ${field}`);
  }
  if (manifest.version !== lock.version) report(`${dir}: stale lockfile version`);
}

const desktop = json('codebase/desktop/package.json');
const flatpak = json('packaging/flatpak/npm/package.json');
const backend = read('codebase/backend/hdr_finisher/config.py').match(/^APP_VERSION = "([^"]+)"/m)?.[1];
if (desktop.version !== backend || desktop.version !== flatpak.version) report('Application versions disagree');
for (const name of ['electron', 'electron-builder']) {
  if (flatpak.dependencies[name] !== desktop.devDependencies[name]) report(`Flatpak ${name} differs from desktop`);
}

// Flatpak installs offline. Its cache must contain the exact tarballs in the lock.
const sources = new Map(json('packaging/flatpak/generated-sources/node-sources.json').map(s => [s.url, s]));
for (const item of Object.values(json('packaging/flatpak/npm/package-lock.json').packages)) {
  if (!item.resolved) continue;
  const [algorithm, digest] = item.integrity.split('-');
  if (sources.get(item.resolved)?.[algorithm] !== Buffer.from(digest, 'base64').toString('hex')) {
    report(`Flatpak tarball missing or changed: ${item.resolved}`);
  }
}
const electronRelease = `https://github.com/electron/electron/releases/download/v${flatpak.dependencies.electron}`;
if (!sources.has(`${electronRelease}/SHASUMS256.txt`)) {
  report('Flatpak Electron checksums are out of date');
}
// The offline builder bypasses npm's runtime download and uses this ZIP directly.
const archive = `electron-v${flatpak.dependencies.electron}-linux-x64.zip`;
const runtime = sources.get(`${electronRelease}/${archive}`);
const recipe = read('packaging/flatpak/io.github.LucienMidnight.hdr-finisher.yml');
const dist = recipe.match(/-c\.electronDist=(\S+)/)?.[1];
if (runtime?.['dest-filename'] !== archive || !/^[a-f0-9]{64}$/.test(runtime.sha256) ||
    !dist?.endsWith(`/${runtime.dest}/${archive}`)) {
  report('Flatpak Electron archive and build recipe must match the desktop runtime');
}

// Public and in-development versions can differ.
const release = read('RELEASE_NOTES.md').match(/^# HDR Finisher (\d+\.\d+\.\d+)/)?.[1];
if (!release || !read('README.md').includes(`/releases/tag/v${release})`) ||
    !read('README.md').includes(`Download ${release}`)) report('README release link and release notes disagree');
const manual = /^(?:README\.md|AGENTS\.md|docs\/(?:[^/]+\.md|(?:getting-started|setup|user-guide|concepts|workflows)\/.*\.md))$/;
const headings = new Map();
function hasSection(file, fragment) {
  if (!headings.has(file)) {
    const titles = read(file).replace(/^```[^]*?^```/gm, '').matchAll(/^#{1,6} (.+)$/gm);
    const slugs = new Set();
    for (const [, title] of titles) {
      const base = title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
      let slug = base;
      for (let i = 1; slugs.has(slug); i++) slug = base + '-' + i;
      slugs.add(slug);
    }
    headings.set(file, slugs);
  }
  return headings.get(file).has(fragment);
}

const current = /^(?:[^/]+\.md|docs\/(?!product\/archive\/|technical\/(?:archive|audits|reports|research|reviews|evidence|incidents|briefs)\/|design\/v1-).+\.md)$/;
for (const file of files.filter(f => current.test(f) || f === 'docs/technical/briefs/v1-stabilization.md')) {
  const doc = read(file).replace(/^```[^]*?^```/gm, '');
  for (const [, url] of doc.matchAll(/\]\(([^)\n]+)\)/g)) {
    const local = url.replace(/^<|>$/g, '');
    if (/^(?:[a-z]+:|\/\/)/i.test(local)) continue;
    const [relative, fragment] = local.split('#');
    const target = relative ? path.join(path.dirname(file), decodeURIComponent(relative.split('?')[0])).replace(/\/$/, '') : file;
    if (/^(codebase\/)?output\//.test(target)) continue;
    if (!paths.has(target)) report(`${file}: ${target}`);
    else if (fragment && manual.test(file) && target.endsWith('.md') && !hasSection(target, decodeURIComponent(fragment))) {
      report(`${file}: missing section ${target}#${fragment}`);
    }
  }
}
for (const error of problems) console.error(error);
if (problems.size) process.exitCode = 1;
else console.log(`Checked ${files.length} tracked paths, release link, npm locks and current documentation links.`);
