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

  if (testDatabaseURL === devDatabaseURL) {
    throw new Error('.env.test DATABASE_URL must point to a different database than .env.')
  }

  if (testEnv.CLOUDINARY_FOLDER !== 'test') {
    throw new Error('.env.test must set CLOUDINARY_FOLDER=test.')
  }

  Object.assign(process.env, testEnv)

  return testEnv
}
