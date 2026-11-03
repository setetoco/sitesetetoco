import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

export const testUser = {
  email: 'dev@payloadcms.com',
  password: 'test',
}

/**
 * Creates (or recreates) an admin user in the test database via the Local API.
 * The REST API ignores `roles` for unauthenticated requests, so it cannot create admins.
 */
export async function seedAdminUser(user: { email: string; password: string }): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: user.email,
      },
    },
  })

  await payload.create({
    collection: 'users',
    data: { ...user, roles: ['admin'] },
  })
}

/**
 * Seeds a test user for e2e admin tests.
 */
export async function seedTestUser(): Promise<void> {
  await seedAdminUser(testUser)
}

/**
 * Cleans up test user after tests
 */
export async function cleanupTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })
}
