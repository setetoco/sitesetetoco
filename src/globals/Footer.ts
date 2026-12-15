import type { GlobalConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import type { IconName } from '@/components/ui/icon'
import { isExampleField } from '@/fields/isExample'
import { link } from '@/fields/link'

import { revalidateTags } from '@/lib/cacheTags'

/** Desenhos da faixa de confiança (catálogo `Icon`), com o nome que o dono vê no painel. */
const TRUST_ICONS: { value: IconName; label: string }[] = [
  { value: 'truck', label: 'Caminhão (frete)' },
  { value: 'refresh', label: 'Setas (troca)' },
  { value: 'shieldCheck', label: 'Escudo (segurança)' },
  { value: 'message', label: 'Balão (WhatsApp)' },
]

/** Rodapé da loja. A coluna "Categorias" é automática (coleção `categories`). */
export const Footer: GlobalConfig = {
  slug: 'footer',
  label: 'Rodapé',
  access: {
    read: publicAccess,
    update: isAdmin,
  },
  hooks: {
    afterChange: [revalidateTags('global_footer')],
  },
  fields: [
    {
      name: 'trust',
      type: 'array',
      label: 'Faixa de confiança',
      labels: { singular: 'Frase', plural: 'Frases' },
      maxRows: 4,
      fields: [
        { name: 'icon', type: 'select', label: 'Ícone', required: true, options: TRUST_ICONS },
        { name: 'text', type: 'text', label: 'Texto', required: true },
        isExampleField(),
      ],
    },
    {
      name: 'about',
      type: 'textarea',
      label: 'Texto da marca',
      admin: { description: 'Aparece abaixo do logo.' },
    },
    {
      name: 'paymentMethods',
      type: 'array',
      label: 'Formas de pagamento',
      labels: { singular: 'Forma de pagamento', plural: 'Formas de pagamento' },
      admin: { description: 'Em texto (ex.: Pix, Visa). O símbolo do Pix só entra no checkout.' },
      fields: [{ name: 'label', type: 'text', label: 'Nome', required: true }, isExampleField()],
    },
    {
      name: 'columns',
      type: 'array',
      label: 'Colunas de links',
      labels: { singular: 'Coluna', plural: 'Colunas' },
      maxRows: 2,
      admin: { description: 'A coluna "Categorias" vem sozinha das categorias da loja.' },
      fields: [
        { name: 'title', type: 'text', label: 'Título', required: true },
        {
          name: 'links',
          type: 'array',
          label: 'Links',
          labels: { singular: 'Link', plural: 'Links' },
          fields: [link({ appearances: false }), isExampleField()],
        },
      ],
    },
    {
      name: 'seo',
      type: 'group',
      label: 'Texto de SEO',
      fields: [
        { name: 'title', type: 'text', label: 'Título' },
        { name: 'text', type: 'textarea', label: 'Texto' },
        isExampleField(),
      ],
    },
    {
      name: 'legal',
      type: 'group',
      label: 'Dados da empresa e políticas',
      admin: {
        description:
          'A lei pede razão social, CNPJ, endereço e contato à vista na loja (Decreto 7.962/2013). Aparecem no rodapé da loja e no do checkout. O ano e o nome da loja entram sozinhos.',
      },
      fields: [
        { name: 'companyName', type: 'text', label: 'Razão social' },
        { name: 'cnpj', type: 'text', label: 'CNPJ' },
        {
          name: 'address',
          type: 'textarea',
          label: 'Endereço',
          admin: { description: 'Completo: rua, número, bairro, cidade, UF e CEP.' },
        },
        { name: 'email', type: 'email', label: 'E-mail de atendimento' },
        { name: 'phone', type: 'text', label: 'Telefone ou WhatsApp' },
        // Vale para os dados da empresa acima, não para os links das políticas.
        isExampleField(),
        {
          name: 'policies',
          type: 'array',
          label: 'Links das políticas',
          labels: { singular: 'Link', plural: 'Links' },
          maxRows: 4,
          admin: {
            description:
              'Trocas e devoluções, arrependimento e privacidade. Aparecem no rodapé do checkout.',
          },
          fields: [link({ appearances: false })],
        },
        {
          name: 'madeWith',
          type: 'text',
          label: 'Frase final',
          defaultValue: 'Feito com axé no Brasil',
        },
      ],
    },
  ],
}
