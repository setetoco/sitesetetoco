import fs from 'fs'
import path from 'path'
import { parse } from 'pg-connection-string'
import { parseEnv } from 'util'

/**
 * Points tests at the test environment from `.env.test` (git-ignored): test database, test Cloudinary folder.
 * Every variable in `.env.test` overrides `.env`. Returns those variables.
 * Fails fast if the file is missing, empty, or points at the same database as `.env`.
 */
export function loadTestEnv(): Record<string, string> {
  const root = process.cwd()
  const testEnvPath = path.resolve(root, '.env.test')

  if (!fs.existsSync(testEnvPath)) {
    throw new Error('Missing .env.test with DATABASE_URL for the test database.')
  }

  const testEnv = parseEnv(fs.readFileSync(testEnvPath, 'utf8')) as Record<string, string>
  const { DATABASE_URL: testDatabaseURL } = testEnv

  if (!testDatabaseURL) {
    throw new Error('DATABASE_URL is empty in .env.test.')
  }

  const devEnvPath = path.resolve(root, '.env')
  const devDatabaseURL = fs.existsSync(devEnvPath)
    ? parseEnv(fs.readFileSync(devEnvPath, 'utf8')).DATABASE_URL
    : undefined

  if (devDatabaseURL && sameDatabase(testDatabaseURL, devDatabaseURL)) {
    throw new Error('.env.test DATABASE_URL must point to a different database than .env.')
  }

  if (testEnv.CLOUDINARY_FOLDER !== 'test') {
    throw new Error('.env.test must set CLOUDINARY_FOLDER=test.')
  }

  Object.assign(process.env, testEnv)

  return testEnv
}

/**
 * Same database identity (host, port and database name as `pg` itself reads the URL:
 * `?host=` wins, the name is decoded and defaults to the user), whatever the password or
 * other query parameters. Host lowercased, default port 5432, Neon's `-pooler` suffix
 * dropped from the first label. Throws on anything but a `postgres(ql)://` URL with a host.
 */
export function sameDatabase(a: string, b: string): boolean {
  const [x, y] = [databaseIdentity(a), databaseIdentity(b)]
  return x.host === y.host && x.port === y.port && x.name === y.name
}

function databaseIdentity(raw: string): { host: string; port: string; name: string } {
  // `parse` is lenient (a bare word becomes a relative URL): require the scheme ourselves.
  if (!/^postgres(ql)?:\/\//i.test(raw)) throw new Error('DATABASE_URL is not a postgres:// URL.')
  const { host, port, database, user } = parse(raw)
  if (!host) throw new Error('DATABASE_URL has no host.')
  return {
    // Neon: `ep-abc-pooler.<region>.aws.neon.tech` (PgBouncer) and `ep-abc.<region>...` are one database.
    host: host.toLowerCase().replace(/^([^.]+)-pooler(?=\.)/, '$1'),
    port: port || '5432',
    name: database ?? user ?? '',
  }
}
