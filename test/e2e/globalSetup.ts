import {PGlite} from '@electric-sql/pglite';
import {citext} from '@electric-sql/pglite/contrib/citext';
import {pg_trgm} from '@electric-sql/pglite/contrib/pg_trgm';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {unaccent} from '@electric-sql/pglite/contrib/unaccent';
import {uuid_ossp} from '@electric-sql/pglite/contrib/uuid_ossp';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {drizzle} from 'drizzle-orm/pglite';
import {migrate} from 'drizzle-orm/pglite/migrator';
import {E2E_JWT_SECRET} from './secrets';
import {createServer} from 'node:net';
import {existsSync, readFileSync} from 'node:fs';

/**
 * One-time setup for the whole e2e run: boots an in-memory Postgres (PGlite)
 * built from the app's migrations (drizzle/), exposes it over a socket, and
 * starts the actual dev server pointed at it via node-postgres
 * (`DB_DRIVER=pg`). Connection
 * details are handed to the colocated route tests through `provide` (see
 * test/e2e/client.ts). No Docker or network required.
 */
type E2EInfo = {baseUrl: string; dbUrl: string; salt: string};

declare module 'vitest' {
  interface ProvidedContext {
    e2e: E2EInfo;
  }
}

// Resolve the device-auth salt the e2e run should use: an explicit env var
// wins, then a local `.env`, otherwise a fixed test value (e.g. in CI). The
// chosen value is written back to `process.env` so the spawned dev server —
// which inherits it — signs and verifies with the same salt.
function resolveContactlessSalt(): string {
  if (process.env.CONTACTLESS_SALT) {
    return process.env.CONTACTLESS_SALT;
  }
  const match =
    existsSync('.env') &&
    readFileSync('.env', 'utf8').match(/^CONTACTLESS_SALT=(.*)$/m);
  if (match) {
    return match[1].trim().replace(/^["']|["']$/g, '');
  }
  return 'e2e-test-salt';
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, () => {
      const {port} = srv.address() as {port: number};
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export default async function setup({
  provide,
}: {
  provide: (key: 'e2e', value: E2EInfo) => void;
}) {
  const salt = resolveContactlessSalt();
  process.env.CONTACTLESS_SALT = salt;

  const db = await PGlite.create({
    extensions: {citext, pg_trgm, pgcrypto, unaccent, uuid_ossp},
  });
  // The same migrations production is on, so the tests see its schema.
  await migrate(drizzle(db), {migrationsFolder: 'drizzle'});

  const dbPort = await freePort();
  // Allow several connections: the dev server's pool plus each test's client.
  const socket = new PGLiteSocketServer({
    db,
    port: dbPort,
    host: '127.0.0.1',
    maxConnections: 10,
  });
  await socket.start();
  const dbUrl = `postgresql://localhost:${dbPort}/postgres`;

  const serverPort = await freePort();
  const server = spawn(
    'node_modules/.bin/vite',
    // `--bypass-lock`: Vite 8 refuses a second dev server for the project
    // while one is running (e.g. `yarn dev` on :3000); this one has its own
    // port and database.
    ['dev', '--port', String(serverPort), '--strictPort', '--bypass-lock'],
    {
      env: {
        ...process.env,
        DB_DRIVER: 'pg',
        TEST_DATABASE_URL: dbUrl,
        // Never the real one: OwnTracks passwords are derived from it.
        JWT_SECRET: E2E_JWT_SECRET,
        // A throwaway key so the server can build Wallet passes. It doesn't
        // match the committed certificate, which signing doesn't check.
        APPLE_WALLET_CREW_PASS_PRIVATE_KEY: generateKeyPairSync('rsa', {
          modulusLength: 2048,
        })
          .privateKey.export({type: 'pkcs1', format: 'pem'})
          .toString(),
      },
      stdio: 'ignore',
    },
  );
  const baseUrl = `http://localhost:${serverPort}`;

  const stop = async () => {
    server.kill('SIGTERM');
    await socket.stop();
    await db.close();
  };

  let ready = false;
  for (let i = 0; i < 90; i++) {
    try {
      await fetch(`${baseUrl}/`);
      ready = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!ready) {
    await stop();
    throw new Error('dev server did not become ready');
  }

  provide('e2e', {baseUrl, dbUrl, salt});

  return stop;
}
