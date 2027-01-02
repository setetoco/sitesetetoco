import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { seoPlugin } from '@payloadcms/plugin-seo'
import type { CollectionConfig, PayloadRequest, Plugin } from 'payload'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { ecommercePlugin } from '@payloadcms/plugin-ecommerce'
import { payloadCloudinaryPlugin } from '@jhb.software/payload-cloudinary-plugin'

import { Page, Product } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'
import { withoutPluginMerge } from '@/collections/Carts/withoutPluginMerge'
import { refuseDeleteWithTransactions } from '@/collections/Carts/refuseDeleteWithTransactions'
import { accountCartOnCreate } from '@/collections/Carts/accountCartOnCreate'
import { cartSecretFromHeader } from '@/collections/Carts/cartSecretFromHeader'
import { normalizeCartItems } from '@/collections/Carts/normalizeCartItems'
import { guardCartStock } from '@/collections/Carts/guardCartStock'
import { withCartSubtotal } from '@/collections/Carts/cartSubtotal'
import { cartWriteAccess } from '@/collections/Carts/cartWriteAccess'
import { lockCartEdits } from '@/collections/Carts/lockCartEdits'
import { guardCartItems, lockCartUpdate } from '@/collections/Carts/guardCartUpdate'
import { ProductsCollection } from '@/collections/Products'
import { keepRealStock } from '@/collections/Products/keepRealStock'
import {
  revalidateShowcase,
  revalidateShowcaseOnChange,
  revalidateShowcaseOnDelete,
} from '@/collections/Products/revalidateShowcase'
import { stockEndpoints } from '@/collections/Products/stockEndpoints'
import { adminOrOutsideTrash, adminOrPublishedOutsideTrash } from '@/access/adminOrPublishedStatus'
import { customerOnlyFieldAccess } from '@/access/customerOnlyFieldAccess'
import { withAddressLimits } from '@/collections/Addresses'
import { isAdmin } from '@/access/isAdmin'
import { isDocumentOwner } from '@/access/isDocumentOwner'
import { currenciesConfig, TIME_ZONE } from '@/lib/locale'
import { ATTEMPT_ISSUES, CHARGEBACK_OUTCOMES, PAYMENT_ISSUES } from '@/lib/orderIssue'
import {
  contactFields,
  deliveryFields,
  orderDeliveryFields,
  shippingChargeFields,
} from '@/fields/checkoutData'
import { checkoutClickField } from '@/fields/checkoutClick'
import { withCartServerFields } from '@/fields/cartServerFields'
import { hidePluginField } from '@/fields/hidePluginField'
import { withPluginFieldCell } from '@/fields/pluginFieldCell'
import { withItemSnapshot } from '@/fields/itemSnapshot'
import { withPriceValidation } from '@/fields/price'
import { shippingFields, withShippingValidation } from '@/fields/shippingData'
import { withStockField } from '@/fields/stockField'
import { dropVisitorAddressedEmails, requireHumanSubmission } from '@/lib/forms/contactGuard'
import { newOrderCode } from '@/lib/orderCode'
import { withUniqueOptionValue, withVariantOptionsValidation } from '@/fields/variantOptions'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import { recordTransactionChange, refuseDeleteWithHistory } from '@/payments/mercadopago/history'
import { guardInitiate } from '@/payments/mercadopago/initiateGuard'
import { brand } from '@/lib/brand'
import { cloudinaryEnv } from '@/lib/cloudinaryEnv'
import { melhorEnvioEnv } from '@/lib/shipping/env'
import { mercadoPagoPublicKey } from '@/lib/mercadoPagoPublicKey'
import { checkTrustedIpHeaderAtStartup } from '@/lib/rateLimit/clientIp'
import { checkTurnstileAtStartup } from '@/lib/turnstile'
import { limitWrites } from '@/lib/rateLimit/hooks'
import { productHref } from '@/lib/product/href'
import { checkDeliveryEdit } from '@/lib/order/checkDeliveryEdit'
import { keepServerMarks } from '@/lib/order/keepServerMarks'
import { releaseFraudAlert } from '@/lib/order/releaseFraudAlert'
import { withOwnerEdits } from '@/lib/order/ownerEdits'
import { WITHDRAWAL_REASONS } from '@/lib/order/withdrawalReasons'
import { adminDatesPlugin } from './adminDates'
import { productSearchPlugin } from './search'

export const generateTitle: GenerateTitle<Product | Page> = ({ doc }) => {
  return doc?.title ? `${doc.title} | ${brand.name}` : brand.name
}

export const generateURL: GenerateURL<Product | Page> = ({ collectionConfig, doc }) => {
  const url = getServerSideURL()
  if (!doc?.slug) return url

  return collectionConfig?.slug === 'products'
    ? `${url}${productHref(doc.slug)}`
    : `${url}/${doc.slug}`
}

// Para na subida se faltar variável ou se a pasta não for dev | test | prod (src/lib/cloudinaryEnv.ts).
const cloudinary = cloudinaryEnv()
// Idem para o Melhor Envio (src/lib/shipping/env.ts): sem token, o app nem sobe.
melhorEnvioEnv()
// Idem para o Turnstile (src/lib/turnstile.ts): em produção, sem as duas chaves o app nem sobe;
// com chave de teste da Cloudflare, sobe com um aviso.
checkTurnstileAtStartup()
// Idem para a chave pública do Mercado Pago (src/lib/mercadoPagoPublicKey.ts): em produção,
// sem ela o app nem sobe.
mercadoPagoPublicKey()
// Idem para o cabeçalho com o IP do cliente (src/lib/rateLimit/clientIp.ts): em produção, sem
// `TRUSTED_IP_HEADER` o app nem sobe.
checkTrustedIpHeaderAtStartup()

/**
 * Hooks da coleção do plugin mais a revalidação do catálogo e da home ao salvar ou apagar: a página
 * de produto mostra rótulo e valor das opções e o rótulo dos tipos de variação, e acha a variação
 * pelo `?variacao=` (slug do valor); e a opção ou o tipo na lixeira tira a variação da venda, com o
 * preço e o "Esgotado" dos cartões (`offeredVariants`). Tipos e opções não têm rascunho: qualquer
 * gravação vale.
 */
const revalidateStore = <T>({ doc, req: { context } }: { doc: T; req: PayloadRequest }): T => {
  if (!context.disableRevalidate) revalidateShowcase()
  return doc
}
const withStoreRevalidation = (hooks: CollectionConfig['hooks']): CollectionConfig['hooks'] => ({
  ...hooks,
  afterChange: [...(hooks?.afterChange ?? []), revalidateStore],
  afterDelete: [...(hooks?.afterDelete ?? []), revalidateStore],
})

/**
 * Campo do pedido que só o servidor grava (a liquidação, pela Local API, que não confere acesso)
 * e só o admin lê: a cliente dona do pedido não o recebe por nenhum caminho da API, e salvar o
 * pedido no painel ou pela API mantém o valor gravado (o Payload ignora o campo sem acesso).
 */
const SERVER_ONLY_FIELD = { read: isAdmin, create: () => false, update: () => false }

export const plugins: Plugin[] = [
  payloadCloudinaryPlugin({
    cloudName: cloudinary.cloudName,
    credentials: {
      apiKey: cloudinary.apiKey,
      apiSecret: cloudinary.apiSecret,
    },
    // Cada ambiente só mexe na sua pasta.
    folder: cloudinary.folder,
    collections: {
      // Media is public: serve files straight from Cloudinary's CDN, not through Payload.
      media: { disablePayloadAccessControl: true },
    },
  }),
  seoPlugin({
    generateTitle,
    generateURL,
  }),
  formBuilderPlugin({
    // Nenhum e-mail a endereço digitado pelo visitante (src/lib/forms/contactGuard.ts).
    beforeEmail: dropVisitorAddressedEmails,
    fields: {
      payment: false,
      // Loja só no Brasil: as listas do plugin são países em inglês e estados dos EUA.
      country: false,
      state: false,
    },
    formSubmissionOverrides: {
      labels: { singular: 'Envio de formulário', plural: 'Envios de formulário' },
      // Formulário de contato: limite por IP no envio (src/lib/rateLimit/), depois o anti-robô
      // (src/lib/forms/contactGuard.ts).
      hooks: { beforeOperation: [limitWrites('contact'), requireHumanSubmission] },
      access: {
        delete: isAdmin,
        read: isAdmin,
        update: isAdmin,
      },
      admin: {
        group: 'Conteúdo',
      },
    },
    formOverrides: {
      labels: { singular: 'Formulário', plural: 'Formulários' },
      access: {
        delete: isAdmin,
        read: isAdmin,
        update: isAdmin,
        create: isAdmin,
      },
      admin: {
        group: 'Conteúdo',
      },
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'confirmationMessage') {
            return {
              ...field,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    FixedToolbarFeature(),
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                  ]
                },
              }),
            }
          }
          return field
        })
      },
    },
  }),
  ecommercePlugin({
    access: {
      adminOnlyFieldAccess: isAdmin,
      // Produtos e variações (as coleções do plugin com rascunho e lixeira).
      adminOrPublishedStatus: adminOrPublishedOutsideTrash,
      customerOnlyFieldAccess,
      isAdmin,
      isDocumentOwner,
    },
    // Endereços salvos com teto por conta e por campo (src/collections/Addresses.ts, P-1731).
    addresses: {
      addressesCollectionOverride: ({ defaultCollection }) => withAddressLimits(defaultCollection),
    },
    currencies: currenciesConfig,
    customers: {
      slug: 'users',
    },
    orders: {
      // No painel, o dono muda só o andamento e o endereço (src/lib/order/ownerEdits.ts).
      ordersCollectionOverride: withOwnerEdits(({ defaultCollection }) => ({
        ...defaultCollection,
        // O endereço corrigido segue a regra do checkout (src/lib/order/checkDeliveryEdit.ts), e salvar o
        // pedido nunca apaga uma marca do servidor gravada no meio (src/lib/order/keepServerMarks.ts).
        hooks: {
          ...defaultCollection.hooks,
          beforeChange: [
            ...(defaultCollection.hooks?.beforeChange ?? []),
            checkDeliveryEdit,
            keepServerMarks,
            // Depois das marcas relidas: a liberação confere o alerta gravado de verdade.
            releaseFraudAlert,
          ],
        },
        admin: {
          ...defaultCollection.admin,
          group: 'Loja',
          // A compra é sempre com conta: o pedido grava a cliente (`customer`), e o
          // `customerEmail` do plugin fica vazio (src/payments/mercadopago/settle.ts) e fora do painel.
          defaultColumns: [
            'createdAt',
            'code',
            'customer',
            'amount',
            'status',
            'withdrawalRequestedAt',
            'fraudAlertAt',
            'stockIssue',
            'paymentIssue',
          ],
          // O pedido tem um nome só: o código que a cliente vê e que vai no e-mail ao dono. O
          // título do plugin é a data.
          useAsTitle: 'code',
          listSearchableFields: [...(defaultCollection.admin?.listSearchableFields ?? []), 'code'],
        },
        fields: [
          // Marcado por `settlePayment` quando o pagamento foi aprovado sem estoque ou em dobro
          // (src/payments/mercadopago/settle.ts); o alerta aparece no topo do pedido.
          {
            name: 'stockIssue',
            type: 'text',
            label: 'Problema no pedido',
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              components: {
                Cell: '@/components/admin/IssueCell#IssueCell',
                Field: '@/components/admin/StockIssueAlert#StockIssueAlert',
              },
            },
          },
          // Marcado por `settlePayment` quando o Mercado Pago estorna (tudo ou parte) ou contesta
          // o pagamento depois do pedido (D-0038); o alerta aparece no topo do pedido.
          {
            name: 'paymentIssue',
            type: 'select',
            label: 'Problema no pagamento',
            options: Object.values(PAYMENT_ISSUES).map((value) => ({ label: value, value })),
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              components: {
                Cell: '@/components/admin/IssueCell#IssueCell',
                Field: '@/components/admin/PaymentIssueAlert#PaymentIssueAlert',
              },
            },
          },
          // O resultado das contestações do pagamento do pedido (C2, P-2080), que a fila lê na API de
          // contestações (src/payments/jobs/chargebackNotice.ts): o alerta do topo segue ele.
          {
            name: 'chargebackOutcome',
            type: 'select',
            label: 'Resultado da contestação',
            options: CHARGEBACK_OUTCOMES.map((value) => ({ label: value, value })),
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              position: 'sidebar',
              condition: (data) => !!data?.chargebackOutcome,
            },
          },
          // O alerta de fraude do Mercado Pago (F4 da lista dos avisos, D-0115): gravado uma vez, só
          // pelo servidor (src/payments/jobs/fraudAlert.ts e o `approve` de settle.ts), e nenhuma
          // leitura de order o apaga. O alerta aparece no topo do pedido e na lista; o dono, depois
          // de conferir a compra, o libera (src/lib/order/releaseFraudAlert.ts), e a marca fica.
          {
            name: 'fraudAlertAt',
            type: 'date',
            label: 'Alerta de fraude em',
            index: true,
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              date: { pickerAppearance: 'dayAndTime', displayFormat: 'dd/MM/yyyy HH:mm' },
              components: {
                Cell: '@/components/admin/FraudAlertCell#FraudAlertCell',
                Field: '@/components/admin/FraudAlert#FraudAlert',
              },
            },
          },
          // A liberação do dono (decisão 2): a caixa não é gravada (virtual); quem grava a data e a
          // conta é o servidor, uma vez só, e a caixa some depois.
          {
            name: 'fraudRelease',
            type: 'checkbox',
            label: 'Conferi a compra: liberar o pedido',
            virtual: true,
            access: { read: isAdmin, create: () => false, update: isAdmin },
            admin: {
              // Cada compra é conferida sozinha: o "Editar vários" da lista não libera em lote.
              disableBulkEdit: true,
              condition: (data) => !!data?.fraudAlertAt && !data?.fraudReleasedAt,
              description:
                'Marque só depois de conferir o pagamento no painel do Mercado Pago. A marca do alerta fica no pedido.',
            },
          },
          {
            name: 'fraudReleasedAt',
            type: 'date',
            label: 'Alerta de fraude liberado em',
            access: SERVER_ONLY_FIELD,
            // No horário de Brasília, como o alerta do topo diz, em qualquer computador. Fuso fixo
            // e virtual, como o `publishedOn` das páginas: nenhuma coluna nova no banco.
            timezone: {
              defaultTimezone: TIME_ZONE,
              supportedTimezones: [{ label: 'São Paulo', value: TIME_ZONE }],
              override: ({ baseField }) => ({
                ...baseField,
                virtual: true,
                access: SERVER_ONLY_FIELD,
                hooks: { afterRead: [() => TIME_ZONE] },
              }),
            },
            admin: {
              readOnly: true,
              position: 'sidebar',
              condition: (data) => !!data?.fraudReleasedAt,
              date: { pickerAppearance: 'dayAndTime', displayFormat: 'dd/MM/yyyy HH:mm' },
            },
          },
          {
            name: 'fraudReleasedBy',
            type: 'relationship',
            relationTo: 'users',
            label: 'Alerta de fraude liberado por',
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              position: 'sidebar',
              condition: (data) => !!data?.fraudReleasedAt,
            },
          },
          // A desistência da compra pela loja (P-1185): gravada só por `requestWithdrawal`
          // (src/lib/order/withdrawal.ts), com a data e a hora do servidor e o motivo opcional;
          // o alerta aparece no topo do pedido, com o que fazer (passo 11 da parte 5).
          {
            name: 'withdrawalRequestedAt',
            type: 'date',
            label: 'Desistência pedida em',
            index: true,
            access: SERVER_ONLY_FIELD,
            admin: {
              readOnly: true,
              date: { pickerAppearance: 'dayAndTime', displayFormat: 'dd/MM/yyyy HH:mm' },
              components: { Field: '@/components/admin/WithdrawalAlert#WithdrawalAlert' },
            },
          },
          {
            name: 'withdrawalReason',
            type: 'select',
            label: 'Motivo da desistência',
            options: Object.entries(WITHDRAWAL_REASONS).map(([value, label]) => ({ label, value })),
            access: SERVER_ONLY_FIELD,
            admin: { readOnly: true, position: 'sidebar' },
          },
          // O código que a cliente vê (decisão 7 da parte 5): sorteado quando o pedido nasce, só
          // pelo servidor; ninguém o troca pela API nem pelo painel (src/lib/orderCode.ts).
          {
            name: 'code',
            type: 'text',
            label: 'Código do pedido',
            unique: true,
            index: true,
            access: { create: () => false, update: () => false },
            admin: { position: 'sidebar', readOnly: true },
            hooks: {
              beforeChange: [
                ({ operation, value }) => (operation === 'create' ? newOrderCode() : value),
              ],
            },
          },
          // Nome, variação e preço da compra em cada item (src/fields/itemSnapshot.ts), copiados da transação.
          // Fora do painel, do plugin: o `shippingAddress` (o checkout grava o `delivery`) e o
          // `customerEmail` (o e-mail da cliente está na conta dela, no campo Cliente).
          // Na lista, a cliente pelo nome gravado no pedido (src/components/admin/CustomerCell.tsx).
          ...withItemSnapshot(
            withPluginFieldCell(
              hidePluginField(
                hidePluginField(defaultCollection.fields, 'shippingAddress'),
                'customerEmail',
              ),
              'customer',
              '@/components/admin/CustomerCell#CustomerCell',
            ),
          ),
          // Endereço, frete e contato copiados da transação por `settlePayment` (src/fields/checkoutData.ts).
          orderDeliveryFields,
          shippingChargeFields,
          contactFields,
        ],
      })),
    },
    payments: {
      paymentMethods: [mercadoPagoAdapter()],
    },
    // O plugin agrupa tudo em "Ecommerce"; o painel é em pt-BR (tests/int/admin-pt-br.int.spec.ts).
    carts: {
      cartsCollectionOverride: ({ defaultCollection }) => ({
        ...defaultCollection,
        // No painel, só para olhar (src/collections/Carts/cartWriteAccess.ts).
        access: cartWriteAccess(defaultCollection.access),
        admin: { ...defaultCollection.admin, group: 'Loja' },
        // Sem a cópia do Payload (`POST /api/carts/:id/duplicate`): copiar o carrinho de outra
        // pessoa não é coisa da loja, e cada cópia regravava todas as linhas.
        disableDuplicate: true,
        // Nem apagar vários de uma vez pela API (`DELETE /api/carts?where=`; some o botão da
        // lista no painel): cada um esperaria a trava sem prazo, com a conexão do banco presa
        // (P-1728). Apagar a conta apaga os carrinhos dela pelo servidor (`overrideAccess`).
        disableBulkDelete: true,
        // Dono e data da compra só pelo servidor (src/fields/cartServerFields.ts).
        fields: withCartServerFields(defaultCollection.fields),
        // A junção do login é a rota da loja (`/conta/carrinho`): o `/:id/merge` do plugin sai
        // (src/collections/Carts/withoutPluginMerge.ts); para na subida sem o endpoint.
        // As edições de item travam a linha do carrinho, como o pagamento que o compra, e
        // carrinho já comprado não aceita edição (src/collections/Carts/lockCartEdits.ts).
        endpoints: lockCartEdits(withoutPluginMerge(defaultCollection.endpoints)),
        hooks: {
          ...defaultCollection.hooks,
          // O segredo do convidado pelo cabeçalho, não pela URL (src/collections/Carts/).
          // O limite por IP das escritas fica na porta da `/api` (src/lib/http/apiGuard.ts): aqui,
          // nas rotas de item do plugin, o convidado chega sem os cabeçalhos (P-1134).
          beforeOperation: [
            cartSecretFromHeader,
            // A cliente logada que cria o carrinho sem dono fica com o da conta, não de convidado
            // (src/collections/Carts/accountCartOnCreate.ts).
            accountCartOnCreate,
            ...(defaultCollection.hooks?.beforeOperation ?? []),
            // A escrita pela API trava a linha antes da leitura e recusa o carrinho comprado
            // (src/collections/Carts/guardCartUpdate.ts, P-1133).
            lockCartUpdate,
          ],
          // Linhas normalizadas e, vindas de fora, no máximo 50, antes de qualquer consulta a
          // produto (src/collections/Carts/normalizeCartItems.ts).
          beforeValidate: [...(defaultCollection.hooks?.beforeValidate ?? []), normalizeCartItems],
          // Estoque e item à venda conferidos na escrita do cliente, antes do subtotal do
          // plugin (src/collections/Carts/guardCartStock.ts).
          beforeChange: [
            // Pela API, os itens só mudam pelas 4 rotas travadas, e o comprado não muda
            // (src/collections/Carts/guardCartUpdate.ts).
            guardCartItems,
            guardCartStock,
            // O subtotal do plugin, lido na mesma transação (src/collections/Carts/cartSubtotal.ts).
            ...withCartSubtotal(defaultCollection.hooks?.beforeChange),
          ],
          // Carrinho com transação não pode ser apagado (src/collections/Carts/).
          beforeDelete: [
            ...(defaultCollection.hooks?.beforeDelete ?? []),
            refuseDeleteWithTransactions,
          ],
        },
      }),
    },
    transactions: {
      transactionsCollectionOverride: ({ defaultCollection }) => ({
        ...defaultCollection,
        // O que decide cobrança nunca é mudado à mão (D-0100): pela API e pelo painel, só para olhar. A
        // loja grava pela Local API, que não confere acesso, com o que lê no Mercado Pago.
        access: {
          ...defaultCollection.access,
          // Escrita aqui, não herdada do plugin: a tentativa leva a referência e o id do pagamento.
          read: isAdmin,
          create: () => false,
          update: () => false,
          delete: () => false,
        },
        // Nome e preço da compra em cada item (src/fields/itemSnapshot.ts) e endereço, frete e
        // contato (src/fields/checkoutData.ts), gravados pelo initiatePayment.
        fields: [
          // O `billingAddress` do plugin fica fora do painel: a tela do checkout não o manda.
          ...withItemSnapshot(hidePluginField(defaultCollection.fields, 'billingAddress')),
          deliveryFields,
          shippingChargeFields,
          contactFields,
          // Resumo do checkout (itens, frete, endereço e contato) para reabrir o Pix pendente
          // só quando nada mudou; uso interno, fora do painel.
          { name: 'checkoutFingerprint', type: 'text', index: true, admin: { hidden: true } },
          // O código do clique que criou a tentativa (`/checkout/tentativa`, G10a-2).
          checkoutClickField,
          // Marcado por `settlePayment` quando o MP aprovou a tentativa e a loja não criou pedido
          // (encerrada antes, ou valor diferente; P-1129, D-0045); o alerta aparece no topo.
          {
            name: 'paymentIssue',
            type: 'select',
            label: 'Problema no pagamento',
            options: Object.values(ATTEMPT_ISSUES).map((value) => ({ label: value, value })),
            admin: {
              readOnly: true,
              components: { Field: '@/components/admin/PaymentIssueAlert#PaymentIssueAlert' },
            },
          },
          // O alerta de fraude do Mercado Pago que chegou antes do pedido (F6): o `approve` o copia
          // para o pedido que nasce, na mesma transação (src/payments/mercadopago/settle.ts).
          {
            name: 'fraudAlertAt',
            type: 'date',
            label: 'Alerta de fraude em',
            admin: {
              readOnly: true,
              date: { pickerAppearance: 'dayAndTime', displayFormat: 'dd/MM/yyyy HH:mm' },
            },
          },
          // Os casos de contestação do pagamento (C2), como a fila os leu na API de contestações:
          // número, prazo das provas, situação da documentação e resultado. Só o servidor grava.
          {
            name: 'chargebackCases',
            type: 'json',
            label: 'Casos de contestação',
            admin: { readOnly: true, condition: (data) => Array.isArray(data?.chargebackCases) },
          },
          // Quantas vezes os casos foram gravados: a gravação só vale sobre a contagem lida, e
          // duas leituras ao mesmo tempo não perdem caso nem mandam o prazo em dobro.
          {
            name: 'chargebackCasesRevision',
            type: 'number',
            admin: { hidden: true },
          },
          // O histórico do pagamento (P-1130) dentro da tentativa, mais novo primeiro. Só o
          // admin: a regra do campo e a leitura de `paymentEvents`, que o Payload confere
          // também na junção. Ninguém cria evento pelo painel (só o servidor grava).
          {
            name: 'history',
            type: 'join',
            label: 'Histórico do pagamento',
            collection: 'paymentEvents',
            on: 'transaction',
            defaultSort: ['-createdAt', '-id'],
            access: { read: isAdmin },
            admin: {
              allowCreate: false,
              defaultColumns: ['createdAt', 'source', 'status', 'mpStatus', 'statusDetail'],
              description: 'Cada mudança desta tentativa, da mais nova para a mais velha.',
            },
          },
        ],
        // Cada mudança vira um evento do histórico, e a tentativa com histórico fica
        // (src/payments/mercadopago/history.ts, P-1130).
        hooks: {
          ...defaultCollection.hooks,
          afterChange: [...(defaultCollection.hooks?.afterChange ?? []), recordTransactionChange],
          beforeDelete: [...(defaultCollection.hooks?.beforeDelete ?? []), refuseDeleteWithHistory],
        },
        admin: {
          ...defaultCollection.admin,
          group: 'Loja',
          // A pendente do Pix aparece com o ID do MP: é por ele que se acha o pagamento no painel do MP.
          defaultColumns: [
            'createdAt',
            'customer',
            'order',
            'amount',
            'status',
            'mercadopago.paymentId',
            'paymentIssue',
          ],
        },
      }),
    },
    products: {
      // A validação de verdade (preço e estoque de produto e variante, em PT-BR) é do
      // adaptador (`cartCharge`): a do plugin pula variantes e responde em inglês.
      validation: () => {},
      productsCollectionOverride: ProductsCollection,
      variants: {
        // Mudar ou apagar um tipo ou uma opção revalida o catálogo e a home (`withStoreRevalidation`).
        // Tipos e opções: leitura pública, menos a lixeira (só do painel, P-1719).
        variantTypesCollectionOverride: ({ defaultCollection }) => ({
          ...defaultCollection,
          access: { ...defaultCollection.access, read: adminOrOutsideTrash },
          hooks: withStoreRevalidation(defaultCollection.hooks),
        }),
        // O valor vira o `?variacao=` da página de produto: único por tipo (src/fields/variantOptions.ts).
        variantOptionsCollectionOverride: ({ defaultCollection }) => ({
          ...defaultCollection,
          access: { ...defaultCollection.access, read: adminOrOutsideTrash },
          fields: defaultCollection.fields.map(withUniqueOptionValue),
          hooks: withStoreRevalidation(defaultCollection.hooks),
        }),
        variantsCollectionOverride: ({ defaultCollection }) => ({
          ...defaultCollection,
          // Rascunho e histórico só no painel, como em produtos (src/collections/Products/).
          access: { ...defaultCollection.access, readVersions: isAdmin },
          // Preço, SKU, peso e medidas ao publicar e opções coerentes com os tipos do
          // produto (src/fields/). Peso e medidas são da variação: o frete cota por ela.
          fields: withPriceValidation([
            ...defaultCollection.fields.map(withVariantOptionsValidation).map(withStockField),
            ...withShippingValidation(
              [
                { name: 'sku', type: 'text', label: 'SKU', unique: true, index: true },
                shippingFields(),
              ],
              'variant',
            ),
          ]),
          // "Ajustar estoque" do painel, como em produtos (src/collections/Products/stockEndpoints.ts).
          endpoints: [...(defaultCollection.endpoints || []), ...stockEndpoints('variants')],
          // Salvar nunca muda o estoque (keepRealStock). A vitrine da home lê estoque e preço da
          // variação publicada: salvar ou apagar a revalida.
          hooks: {
            ...defaultCollection.hooks,
            beforeChange: [
              ...(defaultCollection.hooks?.beforeChange ?? []),
              keepRealStock('variants'),
            ],
            afterChange: [
              ...(defaultCollection.hooks?.afterChange ?? []),
              revalidateShowcaseOnChange,
            ],
            afterDelete: [
              ...(defaultCollection.hooks?.afterDelete ?? []),
              revalidateShowcaseOnDelete,
            ],
          },
        }),
      },
    },
  }),
  // Depois do e-commerce, que cria o endpoint: limite por IP e teto de bytes no corpo do
  // initiate do Mercado Pago (src/payments/mercadopago/initiateGuard.ts).
  guardInitiate,
  // Depois do e-commerce, que cria a coleção `products` (src/plugins/search.ts).
  productSearchPlugin,
  adminDatesPlugin,
]
