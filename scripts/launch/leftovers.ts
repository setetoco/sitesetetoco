/**
 * Sobras do exemplo do Payload (template de e-commerce) que não podem chegar ao
 * lançamento. A lista é a "impressão digital" do exemplo: marcas, links, dados
 * dos EUA e frases exatas em inglês. Palavra solta que também existe em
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
  { category: 'Estados Unidos', pattern: /Michigan|Designed in|\bUSD\b/ },
  {
    category: 'Navegação do exemplo',
    pattern: /Find my order|Source Code|label: '(?:Home|Shop|Account|Payload)'/,
  },
  {
    category: 'Texto em inglês',
    pattern: new RegExp(`(?<![\\w-])(?:${ENGLISH_PHRASES.map(escape).join('|')})(?![\\w-])`, 'i'),
  },
]

export function findLeftovers(text: string, file: string): Leftover[] {
  const found: Leftover[] = []
  text.split('\n').forEach((content, i) => {
    for (const { category, pattern } of RULES) {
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
  for (const name of Object.keys(env)) {
    if (/STRIPE/.test(name) && env[name]) {
      found.push({ category: 'Stripe', file: '.env', line: 0, text: `${name} ainda existe` })
    }
  }
  return found
}
