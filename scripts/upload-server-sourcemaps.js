// Injects Sentry debug IDs into the *final* server function output and uploads
// its source maps. Run after `vercel build`, before `vercel deploy --prebuilt`
// (it edits the files that get deployed).
//
// Why not the Vite plugin: Nitro re-bundles Vite's SSR output into
// `__server.func`, so maps uploaded during the Vite build described code that
// never ran in production. See the Sentry notes in vite.config.ts.
//
// Steps:
//  1. Fill `sourcesContent` from disk (the chained Nitro maps reference `src/`
//     but don't embed it, so Sentry couldn't show code context) and drop
//     TanStack's `?tss-serverfn-split` style query suffixes from source paths.
//  2. `sentry-cli sourcemaps inject` + `upload`.
//  3. Delete the maps from the function — they're never served or loaded at
//     runtime, and keeping the bundle as small as before.
//
// Without SENTRY_AUTH_TOKEN (local builds) it only does step 1 and exits.

import {execFileSync} from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const FUNCTION_DIR = '.vercel/output/functions/__server.func';
const ORG = 'kulturspektakel';
const PROJECT = 'website';
const CONTENT_ROOTS = ['src', 'maizzle', 'node_modules'].map(
  (dir) => realpathSync(dir) + path.sep,
);

if (!existsSync(FUNCTION_DIR)) {
  throw new Error(`${FUNCTION_DIR} not found — run \`vercel build\` first`);
}

function* mapFiles(dir) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Traced (unbundled) dependencies ship as-is without maps.
      if (entry.name !== 'node_modules') yield* mapFiles(full);
    } else if (entry.name.endsWith('.map')) {
      yield full;
    }
  }
}

const maps = [...mapFiles(FUNCTION_DIR)];
for (const file of maps) {
  const map = JSON.parse(readFileSync(file, 'utf8'));
  map.sources = map.sources.map((s) => s.replace(/\?[^/]*$/, ''));
  map.sourcesContent = map.sources.map((s) => {
    const abs = path.resolve(path.dirname(file), map.sourceRoot ?? '', s);
    if (!existsSync(abs)) return null;
    // `sources` can come from a dependency's map: only embed files that
    // really live under src/, maizzle/ or node_modules/, so a crafted absolute or
    // `../` path (or a symlink) can't pull e.g. `.env` into the upload.
    const real = realpathSync(abs);
    return CONTENT_ROOTS.some((root) => real.startsWith(root))
      ? readFileSync(real, 'utf8')
      : null;
  });
  writeFileSync(file, JSON.stringify(map));
}
console.log(`Prepared ${maps.length} server source maps.`);

const authToken = process.env.SENTRY_AUTH_TOKEN;
if (!authToken) {
  console.log('SENTRY_AUTH_TOKEN not set — skipping inject/upload.');
  process.exit(0);
}

const sentryCli = (...args) =>
  execFileSync('node_modules/.bin/sentry-cli', args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      SENTRY_AUTH_TOKEN: authToken,
      SENTRY_ORG: ORG,
      SENTRY_PROJECT: PROJECT,
    },
  });

sentryCli('sourcemaps', 'inject', '--ignore', 'node_modules', FUNCTION_DIR);
sentryCli('sourcemaps', 'upload', '--ignore', 'node_modules', FUNCTION_DIR);

for (const file of maps) rmSync(file);
console.log(`Uploaded and removed ${maps.length} server source maps.`);
