import { LegalLine } from '@/components/Footer/LegalLine'
import { getCachedGlobal } from '@/lib/globals'

/**
 * A linha legal do rodapé (nome, CNPJ e contato), só no papel: ao imprimir o pedido, a moldura da
 * loja sai, e com ela o rodapé (`data-imprimir-pedido`, regra em globals.css). Sem ela, o pedido
 * guardado não diz quem vendeu (Decreto 7.962, arts. 2º e 4º). Os dados de exemplo somem em
 * produção, pela mesma regra do rodapé.
 */
export async function OrderPrintLegal() {
  const { legal } = await getCachedGlobal('footer', 1)()
  return (
    <div
      data-slot="pedido-papel"
      className="hidden border-t border-borda-padrao pt-4 text-xs text-texto-secundario print:block"
    >
      <LegalLine
        legal={legal}
        isProduction={process.env.NODE_ENV === 'production'}
        sealClassName="static shrink-0"
        className="gap-y-1"
      />
    </div>
  )
}
