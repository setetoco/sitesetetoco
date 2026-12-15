/**
 * A reserva da área abaixo do Total do resumo do checkout (sem salto de layout ao trocar a
 * forma nem ao carregar): sem forma, a linha do Pix (até 2 linhas: `pixTotal` quebra) e as
 * parcelas (2 linhas: com o total ao lado, D-0054, o texto quebra na largura do resumo); no
 * cartão, a mesma altura (só as parcelas, ou nada sem 2 parcelas); no Pix, a linha do
 * desconto (1 linha + o vão da grade) entra acima do Total, então a reserva aqui é a mesma
 * menos ela. Em `lh` da letra das linhas (`text-sm`). O resumo (`CheckoutSummary`) e o
 * esqueleto dele (`SummarySkeleton`) usam a mesma: módulo sem `'use client'`, para o
 * esqueleto, do servidor, ler o texto da classe (de um módulo do cliente viria uma
 * referência).
 */
export const NOTES_RESERVE: Record<'pix' | 'other', string> = {
  other: 'min-h-[calc(4lh+--spacing(2))]',
  pix: 'min-h-[3lh]',
}
