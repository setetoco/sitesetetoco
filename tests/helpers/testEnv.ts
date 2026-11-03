import fs from 'fs'
import path from 'path'
import { parseEnv } from 'util'

/**
 * Points tests at the dedicated test database from `.env.test` (git-ignored).
 * Fails fast if the file is missing, empty, or points at the same database as `.env`.
 */
export function loadTestEnv(): string {
  const root = process.cwd()
  const testEnvPath = path.resolve(root, '.env.test')

  if (!fs.existsSync(testEnvPath)) {
    throw new Error('Missing .env.test with DATABASE_URL for the test database.')
  }

  const { DATABASE_URL: testDatabaseURL } = parseEnv(fs.readFileSync(testEnvPath, 'utf8'))

  if (!testDatabaseURL) {
    throw new Error('DATABASE_URL is empty in .env.test.')
  }

  const devEnvPath = path.resolve(root, '.env')
  const devDatabaseURL = fs.existsSync(devEnvPath)
    ? parseEnv(fs.readFileSync(devEnvPath, 'utf8')).DATABASE_URL
    : undefined

  if (testDatabaseURL === devDatabaseURL) {
    throw new Error('.env.test DATABASE_URL must point to a different database than .env.')
  }

  process.env.DATABASE_URL = testDatabaseURL

  return testDatabaseURL
}
