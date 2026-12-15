import { config } from 'zod/v4/core'

/**
 * Roda no navegador antes da hidratação e dos componentes (convenção do Next).
 *
 * A CSP proíbe o `eval` (passo 4.7, D-0053). O Zod testa o `new Function` e, com ele liberado,
 * monta cada objeto com ele; bloqueado, cada tentativa vira um aviso de violação (medido no PC:
 * até 5 por página). Com `jitless`, valida pelo caminho comum, sem tentar. O Zod lê a opção ao
 * criar cada schema: por isso aqui, antes de todos.
 */
config({ jitless: true })
