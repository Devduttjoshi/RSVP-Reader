import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkgPath = path.join(root, 'package.json');
const srcReleasePath = path.join(root, 'src', 'release.json');
const publicReleasePath = path.join(root, 'public', 'release.json');
const swPath = path.join(root, 'public', 'sw.js');

const bumpType = (process.argv[2] || 'patch').toLowerCase();
const isCritical = process.argv.includes('--critical');
const customSummary = process.argv
  .slice(3)
  .filter((arg) => arg !== '--critical')
  .join(' ')
  .trim();

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const release = JSON.parse(fs.readFileSync(srcReleasePath, 'utf8'));

const [major = 1, minor = 0, patch = 0] = String(release.version || pkg.version || '1.0.0')
  .split('.')
  .map((n) => Number.parseInt(n, 10) || 0);

let nextVersion = `${major}.${minor}.${patch + 1}`;
if (bumpType === 'major') {
  nextVersion = `${major + 1}.0.0`;
} else if (bumpType === 'minor') {
  nextVersion = `${major}.${minor + 1}.0`;
}

const now = new Date();
const datePrefix = `${now.getUTCFullYear()}.${String(now.getUTCMonth() + 1).padStart(2, '0')}.${String(now.getUTCDate()).padStart(2, '0')}`;
const prevBuildParts = String(release.buildId || '').split('.');
const sameDayBuildNum =
  prevBuildParts.slice(0, 3).join('.') === datePrefix
    ? (Number.parseInt(prevBuildParts[3] || '0', 10) || 0) + 1
    : 1;

const nextRelease = {
  ...release,
  version: nextVersion,
  buildId: `${datePrefix}.${sameDayBuildNum}`,
  releasedAt: now.toISOString(),
  severity: isCritical ? 'critical' : 'non-critical',
  reason: isCritical ? 'security' : 'version-upgrade',
  requiresDbRefresh: isCritical,
  dbSchemaVersion: isCritical ? (Number(release.dbSchemaVersion) || 1) + 1 : Number(release.dbSchemaVersion) || 1,
  maxDeferDays: isCritical ? 0 : 7,
  title: `RSVP Reader ${nextVersion}`,
  summary: customSummary || release.summary,
};

pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

const releaseJson = `${JSON.stringify(nextRelease, null, 2)}\n`;
fs.writeFileSync(srcReleasePath, releaseJson, 'utf8');
fs.writeFileSync(publicReleasePath, releaseJson, 'utf8');

if (fs.existsSync(swPath)) {
  const swSource = fs.readFileSync(swPath, 'utf8');
  const updatedSw = swSource.replace(
    /const CACHE_NAME = '[^']+';/,
    `const CACHE_NAME = 'rsvp-reader-shell-v${nextVersion}';`
  );
  fs.writeFileSync(swPath, updatedSw, 'utf8');
}

console.log(`Bumped RSVP Reader to v${nextVersion} (build ${nextRelease.buildId})`);
