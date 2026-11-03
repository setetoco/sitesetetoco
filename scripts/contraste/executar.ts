import { PARES_DE_USO } from './pares.ts';
import { CAMINHO_TOKENS, lerTokensCorDoRepo } from './tokens.ts';
import { LIMIAR_TEXTO, LIMIAR_UI, razaoContraste } from './wcag.ts';

/**
 * Gate de contraste do repo (20.7): avalia os 22 pares de uso de 19.10 sobre
 * os tokens materializados em src/app/(app)/tokens.css (fonte única). Falha (exit 1)
 * se qualquer par ficar abaixo do limiar — recomendado como gate de CI (Lote F).
 * Execução: `pnpm contraste`.
 */
export interface ResultadoPar {
  readonly nome: string;
  readonly razao: number;
  readonly limiar: number;
  readonly aprovado: boolean;
}

export function avaliarPares(tokens: ReadonlyMap<string, string>): readonly ResultadoPar[] {
  return PARES_DE_USO.map((par) => {
    const primeiroPlano = tokens.get(par.primeiroPlano);
    const fundo = tokens.get(par.fundo);
    if (primeiroPlano === undefined || fundo === undefined) {
      throw new Error(
        `par "${par.nome}": token ausente em ${CAMINHO_TOKENS} (${par.primeiroPlano} / ${par.fundo})`,
      );
    }
    const razao = razaoContraste(primeiroPlano, fundo);
    const limiar = par.tipo === 'texto' ? LIMIAR_TEXTO : LIMIAR_UI;
    return { nome: par.nome, razao, limiar, aprovado: razao >= limiar };
  });
}

function principal(): void {
  let resultados: readonly ResultadoPar[];
  try {
    resultados = avaliarPares(lerTokensCorDoRepo());
  } catch (erro: unknown) {
    // Falha CONHECIDA do gate = 1 linha acionável + exit 1, sem stack:
    // CSS ausente (ENOENT) ou token ausente/malformado/duplicado (Error puro
    // lançado por tokens.ts/avaliarPares). Erro inesperado mantém o stack.
    const codigo =
      typeof erro === 'object' && erro !== null && 'code' in erro
        ? (erro as { code?: unknown }).code
        : undefined;
    if (codigo === 'ENOENT') {
      console.error(
        `FALHA: ${CAMINHO_TOKENS} não encontrado — executar \`pnpm contraste\` a partir da raiz do repo.`,
      );
      process.exitCode = 1;
      return;
    }
    if (erro instanceof Error && erro.constructor === Error) {
      console.error(`FALHA: ${erro.message}`);
      process.exitCode = 1;
      return;
    }
    throw erro;
  }
  for (const r of resultados) {
    const marca = r.aprovado ? 'ok  ' : 'FALHA';
    console.log(`${marca} ${r.razao.toFixed(2).padStart(5)}:1 (>= ${String(r.limiar)}) ${r.nome}`);
  }
  const aprovados = resultados.filter((r) => r.aprovado).length;
  console.log(`\n${String(aprovados)}/${String(resultados.length)} pares aprovados`);
  if (aprovados !== resultados.length) {
    process.exitCode = 1;
  }
}

// Executa só como CLI (import.meta.main — Node >= 24); importável pelos testes.
if (import.meta.main) {
  principal();
}
