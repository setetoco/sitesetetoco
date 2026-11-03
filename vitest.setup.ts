// Any setup scripts you might need go here

// Load .env files
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'

// Use the dedicated test database from .env.test (never the dev database in .env).
loadTestEnv()
