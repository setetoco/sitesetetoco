import { readRepoWeakFocus } from './focus.ts';
import { USAGE_PAIRS, type UsagePair } from './pairs.ts';
import { TOKENS_PATH, readRepoColorTokens } from './tokens.ts';
import { TEXT_THRESHOLD, UI_THRESHOLD, contrastRatio } from './wcag.ts';

/**
 * Gate de contraste (`pnpm contrast`): avalia os pares de uso de pairs.ts
 * sobre as cores de src/app/(app)/tokens.css e verifica que nenhum componente
 * enfraquece o anel de foco. Falha (exit 1) se algo reprovar.
 */
export interface PairResult {
  readonly name: string;
  readonly ratio: number;
  readonly threshold: number;
  readonly passed: boolean;
}

export function evaluatePairs(
  tokens: ReadonlyMap<string, string>,
  pairs: readonly UsagePair[] = USAGE_PAIRS,
): readonly PairResult[] {
  return pairs.map((pair) => {
    const foreground = tokens.get(pair.foreground);
    const background = tokens.get(pair.background);
    if (foreground === undefined || background === undefined) {
      throw new Error(
        `par "${pair.name}": token ausente em ${TOKENS_PATH} (${pair.foreground} / ${pair.background})`,
      );
    }
    const ratio = contrastRatio(foreground, background);
    const threshold = pair.kind === 'text' ? TEXT_THRESHOLD : UI_THRESHOLD;
    return { name: pair.name, ratio, threshold, passed: ratio >= threshold };
  });
}

function main(): void {
  let results: readonly PairResult[];
  try {
    results = evaluatePairs(readRepoColorTokens());
  } catch (error: unknown) {
    // Falha conhecida (CSS ausente, token ausente ou malformado): uma linha e
    // exit 1. Erro inesperado mantém o stack.
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code === 'ENOENT') {
      console.error(
        `FALHA: ${TOKENS_PATH} não encontrado — executar \`pnpm contrast\` a partir da raiz do repo.`,
      );
      process.exitCode = 1;
      return;
    }
    if (error instanceof Error && error.constructor === Error) {
      console.error(`FALHA: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  for (const r of results) {
    const mark = r.passed ? 'ok  ' : 'FALHA';
    console.log(`${mark} ${r.ratio.toFixed(2).padStart(5)}:1 (>= ${String(r.threshold)}) ${r.name}`);
  }
  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n${String(passedCount)}/${String(results.length)} pares aprovados`);
  if (passedCount !== results.length) {
    process.exitCode = 1;
  }

  const weakFocus = readRepoWeakFocus();
  for (const line of weakFocus) {
    console.log(`FALHA anel de foco enfraquecido: ${line}`);
  }
  console.log(
    weakFocus.length === 0
      ? 'anel de foco: nenhum componente esconde ou enfraquece o token `foco`'
      : `anel de foco: ${String(weakFocus.length)} classe(s) reprovada(s)`,
  );
  if (weakFocus.length > 0) {
    process.exitCode = 1;
  }
}

// Executa só como CLI (import.meta.main — Node >= 24); importável pelos testes.
if (import.meta.main) {
  main();
}
