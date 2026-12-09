/**
 * Slug em pt-BR: minúsculas, sem acento nem cedilha, hífen entre palavras. O
 * `slugify` padrão do Payload só aceita ASCII ("Oxalá" viraria "oxal"). Mora
 * fora do campo do painel (`@/fields/slug`) porque roda também no navegador.
 */
export const slugifyPt = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
