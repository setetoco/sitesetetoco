import fs from 'fs'
import path from 'path'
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
 * Same database identity (host without the default port 5432, lowercased, Neon's `-pooler`
 * suffix dropped from the first label, + database name), whatever the user, password or
 * query parameters. Throws on an invalid URL.
 */
export function sameDatabase(a: string, b: string): boolean {
  const [x, y] = [databaseIdentity(a), databaseIdentity(b)]
  return x.host === y.host && x.name === y.name
}

function databaseIdentity(raw: string): { host: string; name: string } {
  const url = new URL(raw)
  const port = url.port && url.port !== '5432' ? `:${url.port}` : ''
  // Neon: `ep-abc-pooler.<region>.aws.neon.tech` (PgBouncer) and `ep-abc.<region>...` are one database.
  const hostname = url.hostname.toLowerCase().replace(/^([^.]+)-pooler(?=\.)/, '$1')
  return { host: `${hostname}${port}`, name: url.pathname }
}
