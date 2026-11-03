import { readFileSync } from 'node:fs';

/**
 * Lê os tokens de cor MATERIALIZADOS em `src/app/globals.css` — fonte única
 * dos valores (20.7): o script não duplica hex; mudar um token re-roda o gate.
 *
 * Endurecimento (revisão Lote C): TODA declaração `--color-*` é validada —
 * hex fora do formato #rrggbb ou slot duplicado = erro nomeado, nunca descarte
 * silencioso (um token corrompido fora dos 22 pares não pode passar batido).
 *
 * ADR-0017: os slots de papel translúcido (overlay · borda-sobre-inverso)
 * carregam alpha por natureza — aceitos SÓ via allowlist explícita e SÓ no
 * formato moderno `rgb(R G B / A)`. Contraste de cor com alpha não é bem
 * definido sem compor o fundo, então esses slots nunca entram em pares.ts
 * (par que os referencie estoura em hexParaRgb com erro nomeado).
 */
// Projeto novo: lê a referência antiga até os tokens irem para o app (etapa 4).
export const CAMINHO_TOKENS = 'docs/design/referencia/tokens-antigo.css';

const PADRAO_DECLARACAO_COR = /--color-([a-z0-9-]+|\*)\s*:\s*([^;]+);/g;
const PADRAO_HEX_6 = /^#[0-9a-fA-F]{6}$/;
const PADRAO_RGB_ALPHA = /^rgb\( ?\d{1,3} \d{1,3} \d{1,3} \/ 0(?:\.\d{1,3})? ?\)$/;
const SLOTS_COM_ALPHA: ReadonlySet<string> = new Set([
  'overlay',
  'borda-sobre-inverso',
  'borda-funil',
]);

export function lerTokensCor(css: string): ReadonlyMap<string, string> {
  // Comentário CSS não declara token: descontado ANTES do parse — declaração
  // comentada não é duplicidade nem entra no mapa (achado TS-2 da auditoria).
  const cssSemComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = new Map<string, string>();
  for (const casado of cssSemComentarios.matchAll(PADRAO_DECLARACAO_COR)) {
    const slot = casado[1];
    // Normaliza whitespace interno (o formatter quebra `rgb(...)` em linhas).
    const valor = casado[2]?.replace(/\s+/g, ' ').trim();
    if (slot === undefined || valor === undefined) {
      continue;
    }
    if (slot === '*') {
      // Reset de namespace do Tailwind (`--color-*: initial`) — não é token.
      continue;
    }
    if (SLOTS_COM_ALPHA.has(slot)) {
      if (!PADRAO_RGB_ALPHA.test(valor)) {
        throw new Error(
          `token --color-${slot} (slot translúcido da allowlist) fora do formato \`rgb(R G B / A)\`: "${valor}".`,
        );
      }
    } else if (!PADRAO_HEX_6.test(valor)) {
      throw new Error(
        `token --color-${slot} com valor fora do formato #rrggbb: "${valor}" — o gate de contraste (20.7) exige hex de 6 dígitos (alpha só nos slots da allowlist).`,
      );
    }
    if (tokens.has(slot)) {
      throw new Error(
        `token --color-${slot} declarado em duplicidade — corrigir no ${CAMINHO_TOKENS}.`,
      );
    }
    tokens.set(slot, valor.toLowerCase());
  }
  return tokens;
}

export function lerTokensCorDoRepo(caminho: string = CAMINHO_TOKENS): ReadonlyMap<string, string> {
  return lerTokensCor(readFileSync(caminho, 'utf8'));
}
