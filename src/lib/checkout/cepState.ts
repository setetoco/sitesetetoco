import type { UfCode } from '@/lib/brStates'

/**
 * As faixas de CEP de cada UF, da tabela dos Correios, em ordem. A fonte e a data da conferência:
 * `docs/06-integracoes/melhor-envio-e-viacep.md`. Dois trechos não são de estado nenhum
 * (00000000 a 00999999 e 78900000 a 78999999).
 */
const RANGES: readonly (readonly [from: number, to: number, uf: UfCode])[] = [
  [1_000_000, 19_999_999, 'SP'],
  [20_000_000, 28_999_999, 'RJ'],
  [29_000_000, 29_999_999, 'ES'],
  [30_000_000, 39_999_999, 'MG'],
  [40_000_000, 48_999_999, 'BA'],
  [49_000_000, 49_999_999, 'SE'],
  [50_000_000, 56_999_999, 'PE'],
  [57_000_000, 57_999_999, 'AL'],
  [58_000_000, 58_999_999, 'PB'],
  [59_000_000, 59_999_999, 'RN'],
  [60_000_000, 63_999_999, 'CE'],
  [64_000_000, 64_999_999, 'PI'],
  [65_000_000, 65_999_999, 'MA'],
  [66_000_000, 68_899_999, 'PA'],
  [68_900_000, 68_999_999, 'AP'],
  [69_000_000, 69_299_999, 'AM'],
  [69_300_000, 69_399_999, 'RR'],
  [69_400_000, 69_899_999, 'AM'],
  [69_900_000, 69_999_999, 'AC'],
  [70_000_000, 72_799_999, 'DF'],
  [72_800_000, 72_999_999, 'GO'],
  [73_000_000, 73_699_999, 'DF'],
  [73_700_000, 76_799_999, 'GO'],
  [76_800_000, 76_999_999, 'RO'],
  [77_000_000, 77_999_999, 'TO'],
  [78_000_000, 78_899_999, 'MT'],
  [79_000_000, 79_999_999, 'MS'],
  [80_000_000, 87_999_999, 'PR'],
  [88_000_000, 89_999_999, 'SC'],
  [90_000_000, 99_999_999, 'RS'],
]

/**
 * A UF de um CEP de 8 números, pela faixa dele. `null` = não sei (CEP fora do formato ou fora
 * da tabela): quem confere um endereço com isto aceita, nunca recusa.
 */
export function stateOfCep(cep: string): UfCode | null {
  if (!/^\d{8}$/.test(cep)) return null
  const value = Number(cep)
  return RANGES.find(([from, to]) => value >= from && value <= to)?.[2] ?? null
}
