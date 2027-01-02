import {existsSync, readFileSync} from 'node:fs';
import {defineConfig, loadEnv, type Environment} from 'vite';
import {tanstackStart} from '@tanstack/react-start/plugin/vite';
import {nitro} from 'nitro/vite';
import {sentryTanstackStart} from '@sentry/tanstackstart-react/vite';
import viteReact from '@vitejs/plugin-react';

// Load `SENTRY_*` vars from `.env` (written by `yarn sync:env` before the CI
// build). `.env` is read regardless of mode, so a fixed mode is fine here — and
// keeping the config an object (not a function) lets the vitest configs
// `mergeConfig` it.
const env = loadEnv('production', process.cwd(), 'SENTRY');

// `public/` files, served as-is under their own names. Not hashed, so a moderate
// TTL rather than `immutable` — a replaced logo or updated font stylesheet still
// rolls out within the day. Without an entry a file goes out as
// `max-age=0, must-revalidate` and is revalidated on every repeat visit.
const PUBLIC_CACHE = {
  'cache-control': 'public, max-age=600, s-maxage=86400',
};

// Nitro re-bundles Vite's SSR output with rolldown, which doesn't pick up the
// input files' source maps on its own — its maps came out empty. Handing each
// chunk's map over in `load` lets rolldown chain them, so the function's maps
// point back to `src/` (see the Sentry note on the plugins below).
const loadSsrInputSourcemaps = {
  name: 'load-ssr-input-sourcemaps',
  load(id: string) {
    if (!id.includes('/node_modules/.nitro/vite/services/')) {
      return null;
    }
    const mapPath = `${id}.map`;
    if (!existsSync(mapPath)) {
      return null;
    }
    return {
      code: readFileSync(id, 'utf8'),
      map: readFileSync(mapPath, 'utf8'),
    };
  },
};

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    tanstackStart({
      // Tests are colocated with route files; don't treat them as routes.
      router: {
        routeFileIgnorePattern: '\\.(test|spec)\\.',
      },
    }),
    nitro({
      preset: 'vercel',
      compatibilityDate: '2026-10-17',
      sourcemap: true,
      // Nitro bundles every dependency unless told otherwise. These locate
      // files at runtime in ways a bundle can't follow, so ship them unbundled.
      // `@google-cloud/tasks` and `google-gax` read their `.proto`/`.json`
      // descriptors via `__dirname`, which doesn't exist in the bundled ESM
      // output; the tracer finds those files on its own. `pdfkit` (under
      // `@react-pdf/renderer`) `require`s its standard fonts through its
      // package.json `imports` map (`#standard-fonts/*`), which the tracer
      // can't follow, so `*` copies the whole package.
      traceDeps: ['@google-cloud/tasks', 'google-gax', 'pdfkit*'],
      // The /api/tasks/nuclino-update-message cron scans the whole Nuclino
      // workspace (~14 sequential paginated requests, ~7s) since the API has
      // no recency sort. That brushes Vercel's default function timeout and
      // intermittently 504s. Raise the ceiling (a max, billed by actual time).
      vercel: {
        functions: {
          maxDuration: 60,
        },
      },
      // Left to Nitro's per-package grouping, rolldown merged React's jsx-runtime
      // and `@tanstack/react-db` into one chunk, so every route that renders
      // JSX loaded TanStack DB and the Neon realtime client on cold start, though
      // only /crew/booking uses them. A higher-priority group keeps them apart.
      rolldownConfig: {
        plugins: [loadSsrInputSourcemaps],
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'live-db',
                test: /node_modules[\\/](@tanstack[\\/](react-)?db|@neon[\\/]realtime)/,
                priority: 10,
              },
            ],
          },
        },
      },
      // These compile into `.vercel/output/config.json` *above* the
      // `filesystem` handle and the `/__server` catch-all, so they're
      // resolved at the edge and never reach the function.
      routeRules: {
        // Short marketing URLs printed on menus and signage. Answering them
        // here means the 307 — which never varies — costs no invocation, where
        // the route files' `beforeLoad` had to boot the SSR function to emit it.
        // src/routes/vegan.tsx and glutenfrei.tsx are kept as the `vite dev`
        // fallback (route rules are edge-only) and as the type-checked record of
        // these destinations; production never reaches them.
        '/vegan': {
          redirect: {to: '/speisekarte?filter=vegan', status: 307},
        },
        '/glutenfrei': {
          redirect: {to: '/speisekarte?filter=glutenfrei', status: 307},
        },
        // The Buden editor moved under contactless; the rest of the path
        // (`<listId>`) is unchanged. An old `.../statistik` lands on the
        // `statistik` route, which forwards to `/stats` (a route rule can't
        // rename a middle segment). Edge-only, so `vite dev` 404s the old URLs.
        '/crew/produkte': {
          redirect: {to: '/crew/contactless/lists', status: 307},
        },
        '/crew/produkte/**': {
          redirect: {to: '/crew/contactless/lists/**', status: 307},
        },
        // The Spülmobil's old page, now part of /verleih, under both the
        // umlaut-free spelling and the umlaut one — the latter as written and
        // percent-encoded, as it's unclear which form the edge matches against.
        '/spuelmobil': {
          redirect: {to: '/verleih', status: 307},
        },
        '/spülmobil': {
          redirect: {to: '/verleih', status: 307},
        },
        '/sp%C3%BClmobil': {
          redirect: {to: '/verleih', status: 307},
        },
        // Same, but off-site — and unlike the two above it had no
        // `Cache-Control` at all, since a `beforeLoad` redirect never reaches
        // the `_main` loader that sets one.
        '/learn': {
          redirect: {to: 'https://youtu.be/EakoNs1PP1c', status: 307},
        },
        // Vite's content-hashed output: the hash changes whenever the bytes do,
        // so these are safe to pin forever. Without this they went out as
        // `max-age=0, must-revalidate` and every repeat visit revalidated every
        // chunk.
        '/assets/**': {
          headers: {
            'cache-control': 'public, max-age=31536000, immutable',
          },
        },
        // See PUBLIC_CACHE above for why these get a TTL at all.
        '/styles/**': {headers: PUBLIC_CACHE},
        '/logos/**': {headers: PUBLIC_CACHE},
        '/genre/**': {headers: PUBLIC_CACHE},
        '/maizzle/**': {headers: PUBLIC_CACHE},
        '/marker.png': {headers: PUBLIC_CACHE},
        '/fallback.svg': {headers: PUBLIC_CACHE},
        '/robots.txt': {headers: PUBLIC_CACHE},
        '/favicon.ico': {headers: PUBLIC_CACHE},
        '/apple-touch-icon.png': {headers: PUBLIC_CACHE},
      },
    }),
    viteReact(),
    // Uploads source maps to Sentry. Auto-skips upload when no auth token is
    // present, so local/preview builds without SENTRY_AUTH_TOKEN are a no-op.
    //
    // The debug-ID injection + upload plugin (`sentry-vite-plugin`) is limited
    // to the client build. Nitro re-bundles the SSR output into
    // `.vercel/output/functions/__server.func`, so maps uploaded from the SSR
    // environment never matched the code that actually runs (every server
    // stack trace was unsymbolicated). Server maps are injected and uploaded
    // from the final Nitro output instead: `scripts/upload-server-sourcemaps.js`.
    ...sentryTanstackStart({
      org: 'kulturspektakel',
      project: 'website',
      authToken: env.SENTRY_AUTH_TOKEN,
      // Client maps must not be published: `build.sourcemap: 'hidden'` drops
      // the `sourceMappingURL` comment, and this removes the files themselves
      // once uploaded (runs even when the upload is skipped). Scoped
      // explicitly because Sentry's default, `./**/*.map`, would also sweep
      // `node_modules`. Server-function maps stay; they're never served.
      sourcemaps: {
        filesToDeleteAfterUpload: [
          './dist/client/**/*.map',
          './.vercel/output/static/**/*.map',
        ],
      },
    })
      // Dropped, to keep the server SDK lean (see `src/instrument.server.ts`):
      // - `sentry-tanstackstart-server-instrumentation` bundles
      //   `instrument.server.ts` into a Nitro startup plugin. `server.ts`
      //   already imports it, so this would load a second, unbundled copy of
      //   the SDK and run `Sentry.init` twice on every cold start.
      // - `code-transformer` (Orchestrion) injects build-time tracing hooks
      //   into server dependencies; server tracing is deliberately off.
      .filter(
        (plugin) =>
          plugin.name !== 'sentry-tanstackstart-server-instrumentation' &&
          plugin.name !== 'code-transformer',
      )
      .map((plugin) =>
        plugin.name === 'sentry-vite-plugin' ||
        plugin.name === 'sentry-vite-upload-staging'
          ? {
              ...plugin,
              applyToEnvironment: (env: Environment) => env.name === 'client',
            }
          : plugin,
      ),
  ],
  environments: {
    // Unlike the client's `hidden`, keep the `sourceMappingURL` comment so
    // Nitro's re-bundle (`sourcemap: true` above) chains back to `src/`. These
    // files only ship inside the function and are never served.
    ssr: {build: {sourcemap: true}},
  },
  ssr: {
    // Nitro bundles every dependency into the function anyway (bar its
    // `traceDeps` and native packages), but it does so *after* this SSR build,
    // and packages listed here are already tree-shaken by Vite by then. Cold
    // starts dominate this function's billed CPU, so barrel-shaped packages
    // belong here: this list saves ~5% (measured: ~1.20 s vs ~1.27 s CPU for a
    // cold `/`). Chakra's own dependency tree (`@ark-ui/react`, the ~74
    // `@zag-js/*` packages) has to be listed alongside it — the wrapper alone
    // leaves the actual payload untouched.
    //
    // Pick candidates by *measuring*, not by package size. `react-icons`,
    // `zod`, `formik`, `downshift` and `markdown-to-jsx` were all tried here and
    // reverted: no measurable change, because V8 compiles function bodies
    // lazily, so a 1.7 MB file of icon factory calls evaluates in ~20 ms. To
    // measure, import a package on its own inside `.vercel/output/functions/
    // __server.func` and diff `process.cpuUsage()`.
    noExternal: [
      'iban-ts',
      '@chakra-ui/react',
      'date-fns',
      '@ark-ui/react',
      /^@zag-js\//,
      /^@internationalized\//,
      '@pandacss/is-valid-prop',
    ],
  },
  build: {
    sourcemap: 'hidden',
  },
  server: {
    port: 3000,
    host: true,
    allowedHosts: ['daniels-mac-studio.local'],
  },
});
