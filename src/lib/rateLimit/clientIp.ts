import { isIP, isIPv6 } from 'node:net'

import type { Env } from '@/lib/envKey'

/**
 * O IP de quem fez o pedido, inteiro (o `siteverify` do Turnstile o quer assim).
 *
 * Só vale um cabeçalho que o cliente não forja. Com `TRUSTED_IP_HEADER` (o da hospedagem, como
 * `cf-connecting-ip` atrás da Cloudflare), é ele. Sem a variável, o último item do
 * `x-forwarded-for`: o que o proxy mais próximo pôs (o `next start` põe o do socket), não o que
 * o cliente mandou. Fora do formato de IP, `null`.
 */
export function clientAddress(headers: Headers, env: Env = process.env): string | null {
  const trusted = env.TRUSTED_IP_HEADER?.trim().toLowerCase()
  const raw = trusted
    ? headers.get(trusted)?.split(',')[0]
    : headers.get('x-forwarded-for')?.split(',').at(-1)
  const ip = raw?.trim() ?? ''
  return isIP(ip) ? ip : null
}

/**
 * A chave do limite de pedidos: o `clientAddress`, com o IPv6 no bloco /64. Uma conexão recebe
 * um bloco inteiro, e contar por endereço deixaria cada pedido sair de um IP novo.
 */
export function clientIp(headers: Headers, env: Env = process.env): string | null {
  const ip = clientAddress(headers, env)
  return ip && isIPv6(ip) ? ipv6Block(ip) : ip
}

/** Os 4 primeiros grupos (o /64) do IPv6, por extenso e em minúsculas. */
function ipv6Block(ip: string): string {
  const [head, tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = ip.includes('::') && tail ? tail.split(':') : []
  // IPv4 no fim (::ffff:1.2.3.4) ocupa 2 grupos; para o /64, só a contagem importa.
  const size = (groups: string[]) => groups.reduce((n, g) => n + (g.includes('.') ? 2 : 1), 0)
  const groups = ip.includes('::')
    ? [...left, ...Array(8 - size(left) - size(right)).fill('0'), ...right]
    : left
  return `${groups
    .slice(0, 4)
    .map((g) => g.padStart(4, '0'))
    .join(':')}::/64`
}
