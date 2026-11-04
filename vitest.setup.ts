// Preparação dos testes de integração.

// Carrega as variáveis de ambiente.
import 'dotenv/config'

import { loadTestEnv } from './tests/helpers/testEnv'

// Banco de teste dedicado (nunca o banco de desenvolvimento).
loadTestEnv()
