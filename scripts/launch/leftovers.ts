/**
 * Sobras do exemplo do Payload (template de e-commerce) que não podem chegar ao
 * lançamento. A lista é a "impressão digital" do exemplo: marcas, links, dados
 * de fora do Brasil, banco do exemplo e frases exatas em inglês. Palavra solta que também existe em
 * português (Total, Status) fica de fora para não dar falso positivo.
 * Usado por `pnpm check:launch` (scripts/launch/run.ts).
 */
export type Leftover = { category: string; file: string; line: number; text: string }

type Rule = { category: string; pattern: RegExp }

const ENGLISH_PHRASES = [
  'All rights reserved',
  'Your cart is empty',
  'Your cart',
  'My Cart',
  'My account',
  'Manage account',
  'Log in',
  'Log out',
  'Create Account',
  'Forgot password',
  'You have no orders',
  'View all orders',
  'View Order',
  'Recent Orders',
  'Order Date',
  'No addresses found',
  'Shipping Address',
  'Shipping is the same as billing',
  'Processing your payment',
  'Related Products',
  'Out of stock',
  'Add to cart',
  'This page could not be found',
  'This item is no longer available',
  'This field is required',
  'No products found',
  'Sort by',
  'Search for products',
  'Welcome to your dashboard',
  'Request submitted',
  'Oh no!',
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const RULES: Rule[] = [
  { category: 'Stripe', pattern: /stripe/i },
  {
    category: 'Marca do Payload',
    pattern:
      /payloadcms\.com|github\.com\/payloadcms|Crafted by Payload|Payload logo|Payload Inc|Payload Commerce|Ecommerce template for Payload|Payload Ecommerce Template|'@payloadcms'/i,
  },
  // Dados de fora do Brasil: cidade, moeda e código de país (`country: 'XX'`) que não seja BR.
  {
    category: 'Fora do Brasil',
    pattern: /Michigan|Designed in|\bUSD\b|\bLondon\b|country: '(?!BR')[A-Z]{2}'/,
  },
  // O exemplo vem com MongoDB; a loja usa Postgres (docs/09-engenharia/stack.md).
  { category: 'Banco do exemplo', pattern: /mongodb/i },
  {
    category: 'Navegação do exemplo',
    pattern: /Find my order|Source Code|label: '(?:Home|Shop|Account|Payload)'/,
  },
  // O exemplo do protótipo da home (cupom, CNPJ e WhatsApp de mentira) não pode ir ao ar.
  {
    category: 'Exemplo do protótipo',
    pattern: /BEMVINDO|00\.000\.000\/0001-00|5511999999999|\+12 mil/,
  },
  {
    category: 'Texto em inglês',
    pattern: new RegExp(`(?<![\\w-])(?:${ENGLISH_PHRASES.map(escape).join('|')})(?![\\w-])`, 'i'),
  },
]

/**
 * Exceção na própria linha: `check-launch-ok: <motivo>` (em comentário). Só cala
 * texto em inglês (termo que fica em inglês de propósito); Stripe, marca do Payload,
 * fora do Brasil, banco do exemplo, navegação do exemplo e exemplo do protótipo nunca têm
 * exceção. O motivo é obrigatório (2+ palavras);
 * sem ele, a linha reprova como "Exceção sem motivo".
 */
export function lineException(line: string): 'ok' | 'sem-motivo' | null {
  const match = /check-launch-ok:(.*)$/.exec(line)
  if (!match) return null
  const reason = match[1]!.replace(/\*\/\s*\}?\s*$/, '').trim()
  return reason.split(/\s+/).filter(Boolean).length >= 2 ? 'ok' : 'sem-motivo'
}

/** Arquivos de texto que a varredura lê (o .env real é lido à parte, sem mostrar valores). */
const TEXT =
  /\.(?:[cm]?[jt]sx?|json|md|css|scss|svg|txt|xml|html|webmanifest)$|(?:^|\/)\.env\.example$/
const SKIP = new Set(['src/payload-types.ts', 'src/payload-generated-schema.ts'])

export const isScanned = (file: string) => TEXT.test(file) && !SKIP.has(file)

export function findLeftovers(text: string, file: string): Leftover[] {
  const found: Leftover[] = []
  text.split('\n').forEach((content, i) => {
    const exception = lineException(content)
    if (exception === 'sem-motivo') {
      found.push({ category: 'Exceção sem motivo', file, line: i + 1, text: content.trim() })
      return
    }
    for (const { category, pattern } of RULES) {
      if (exception === 'ok' && category === 'Texto em inglês') continue
      if (pattern.test(content)) found.push({ category, file, line: i + 1, text: content.trim() })
    }
  })
  return found
}

/** Valores do .env.example do Payload. O valor nunca é mostrado, só o nome. */
const ENV_DEFAULTS: Record<string, string> = {
  COMPANY_NAME: 'Payload Inc.',
  SITE_NAME: 'Payload Commerce',
  TWITTER_CREATOR: '@payloadcms',
  TWITTER_SITE: 'https://nextjs.org/commerce',
}

/** Segredos de exemplo do .env.example do Payload: quem os conhece entra na pré-visualização ou forja a sessão. */
const SECRET_DEFAULTS: Record<string, string> = {
  PAYLOAD_SECRET: 'mygeneratedsecret',
  PREVIEW_SECRET: 'demo-draft-secret',
}

export function envLeftovers(env: Record<string, string | undefined>): Leftover[] {
  const found: Leftover[] = []
  for (const [name, example] of Object.entries(ENV_DEFAULTS)) {
    if (env[name]?.trim() === example) {
      found.push({
        category: 'Marca do Payload',
        file: '.env',
        line: 0,
        text: `${name} ainda é o valor do exemplo`,
      })
    }
  }
  for (const [name, example] of Object.entries(SECRET_DEFAULTS)) {
    if (env[name]?.trim() === example) {
      found.push({
        category: 'Segredo do exemplo',
        file: '.env',
        line: 0,
        text: `${name} ainda é o valor do exemplo`,
      })
    }
  }
  for (const name of Object.keys(env)) {
    if (/STRIPE/.test(name) && env[name]) {
      found.push({ category: 'Stripe', file: '.env', line: 0, text: `${name} ainda existe` })
    }
  }
  return found
}
