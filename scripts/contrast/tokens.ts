import { readFileSync } from 'node:fs';

/**
 * Lê os tokens de cor de `src/app/(app)/tokens.css`, a fonte única dos valores.
 * Toda declaração `--color-*` é validada: hex fora de #rrggbb ou token
 * duplicado é erro nomeado, nunca descarte silencioso. Tokens translúcidos
 * (decorativos) entram só pela lista abaixo, no formato `rgb(R G B / A)`, e
 * nunca em pairs.ts.
 */
export const TOKENS_PATH = 'src/app/(app)/tokens.css';

const COLOR_DECLARATION = /--color-([a-z0-9-]+|\*)\s*:\s*([^;]+);/g;
const HEX6 = /^#[0-9a-fA-F]{6}$/;
const RGB_ALPHA = /^rgb\( ?\d{1,3} \d{1,3} \d{1,3} \/ 0(?:\.\d{1,3})? ?\)$/;
const ALPHA_TOKENS: ReadonlySet<string> = new Set([
  'overlay',
  'borda-sobre-inverso',
  'borda-funil',
]);

export function readColorTokens(css: string): ReadonlyMap<string, string> {
  // Comentário não declara token: removido antes de ler.
  const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = new Map<string, string>();
  for (const match of cssWithoutComments.matchAll(COLOR_DECLARATION)) {
    const token = match[1];
    // Normaliza whitespace interno (o formatter quebra `rgb(...)` em linhas).
    const value = match[2]?.replace(/\s+/g, ' ').trim();
    if (token === undefined || value === undefined) {
      continue;
    }
    if (token === '*') {
      // Reset de namespace do Tailwind (`--color-*: initial`) — não é token.
      continue;
    }
    if (ALPHA_TOKENS.has(token)) {
      if (!RGB_ALPHA.test(value)) {
        throw new Error(
          `token --color-${token} (slot translúcido da allowlist) fora do formato \`rgb(R G B / A)\`: "${value}".`,
        );
      }
    } else if (!HEX6.test(value)) {
      throw new Error(
        `token --color-${token} com valor fora do formato #rrggbb: "${value}" (alpha só nos tokens translúcidos da lista).`,
      );
    }
    if (tokens.has(token)) {
      throw new Error(
        `token --color-${token} declarado em duplicidade — corrigir no ${TOKENS_PATH}.`,
      );
    }
    tokens.set(token, value.toLowerCase());
  }
  return tokens;
}

export function readRepoColorTokens(path: string = TOKENS_PATH): ReadonlyMap<string, string> {
  return readColorTokens(readFileSync(path, 'utf8'));
}
