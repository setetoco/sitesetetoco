import { isIP, isIPv6 } from 'node:net'

import type { Env } from '@/lib/envKey'

/** Nome de cabeçalho HTTP válido (letras, números e hífen), como `cf-connecting-ip`. */
const HEADER_NAME = /^[a-z0-9-]+$/

/** IPv4 escrito como IPv6 (`::ffff:1.2.3.4`): é como o socket em `::` mostra um cliente IPv4. */
const MAPPED_IPV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i

/**
 * O IP de quem fez o pedido, inteiro (o `siteverify` do Turnstile o quer assim).
 *
 * Com `TRUSTED_IP_HEADER` (o da hospedagem, como `cf-connecting-ip` atrás da Cloudflare), é o
 * 1º item dele. Sem a variável (só fora de produção: `checkTrustedIpHeaderAtStartup`), o último
 * item do `x-forwarded-for`. Esse só é confiável atrás de um proxy que acrescenta o IP de quem
 * chegou a ele: o `next start` sozinho só põe o IP do socket quando o cabeçalho falta, e aí o
 * cliente escolhe o valor. O IPv4 escrito como IPv6 volta a ser IPv4. Fora do formato, `null`.
 */
export function clientAddress(headers: Headers, env: Env = process.env): string | null {
  const trusted = env.TRUSTED_IP_HEADER?.trim().toLowerCase()
  const raw = trusted
    ? headers.get(trusted)?.split(',')[0]
    : headers.get('x-forwarded-for')?.split(',').at(-1)
  const ip = raw?.trim() ?? ''
  if (!isIP(ip)) return null
  const mapped = MAPPED_IPV4.exec(ip)?.[1]
  return mapped && isIP(mapped) === 4 ? mapped : ip
}

/**
 * Na subida do app, em produção: sem `TRUSTED_IP_HEADER` (ou com um nome que não é de
 * cabeçalho), para. Sem ele, o IP dos limites viria de um cabeçalho que o cliente pode mandar,
 * e um robô trocaria de "IP" a cada tentativa. O `next build` também roda em produção e não
 * atende pedido: fica de fora.
 */
export function checkTrustedIpHeaderAtStartup(env: Env = process.env): void {
  if (env.NODE_ENV !== 'production' || env.NEXT_PHASE === 'phase-production-build') return
  const header = env.TRUSTED_IP_HEADER?.trim().toLowerCase() ?? ''
  if (!HEADER_NAME.test(header)) {
    throw new Error(
      'TRUSTED_IP_HEADER: defina o cabeçalho com o IP do cliente que a hospedagem põe (ex.: cf-connecting-ip). Sem ele, os limites por IP não protegem a loja.',
    )
  }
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
