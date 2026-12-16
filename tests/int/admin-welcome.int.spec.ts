import { existsSync, readdirSync, readFileSync } from 'node:fs'

import { render, screen } from '@testing-library/react'
import React from 'react'
import { describe, expect, test } from 'vitest'

import { ForgotPasswordView } from '@/components/admin/ForgotPasswordView'
import { BeforeLogin } from '@/components/BeforeLogin'
import config from '@/payload.config'
import { findEnglishUiText } from '../../scripts/launch/english.ts'

/**
 * Componentes próprios do painel (boas-vindas do login e do painel, botão de
 * dados de exemplo, alertas): texto de tela em pt-BR. Usa o mesmo detector do
 * `pnpm check:launch`, que lê o código com o parser do TypeScript.
 */
const ADMIN_DIR = 'src/components/admin'
const FILES = [
  'src/components/BeforeLogin/index.tsx',
  'src/components/BeforeDashboard/index.tsx',
  'src/components/BeforeDashboard/SeedButton/index.tsx',
  // componentes de admin (alertas, campos): tudo que estiver na pasta
  ...(existsSync(ADMIN_DIR) ? readdirSync(ADMIN_DIR).map((f) => `${ADMIN_DIR}/${f}`) : []),
]

describe('componentes do painel em pt-BR (etapa 1)', () => {
  test.each(FILES)('%s não tem texto de tela em inglês', (file) => {
    const found = findEnglishUiText(readFileSync(file, 'utf8'), file)
    expect(found.map((f) => `${f.line}: ${f.text}`)).toEqual([])
  })
})

describe('boas-vindas do login', () => {
  test('o link para o login da loja é relativo (/login): não depende de variável de ambiente nem de domínio', () => {
    render(React.createElement(BeforeLogin))
    const link = screen.getByRole('link', { name: 'página de login da loja' })
    expect(link.getAttribute('href')).toBe('/login')
  })
})

// O "esqueci a senha" do painel (decisão 7 da parte 6): o pedido do e-mail passa pelo anti-robô,
// que o formulário do Payload não manda; a tela leva à da loja.
describe('"esqueci a senha" do painel', () => {
  test('a tela do painel troca o formulário do Payload por um link para a tela da loja', async () => {
    const { admin } = await config
    expect(admin.components?.views?.forgot?.Component).toBe(
      '@/components/admin/ForgotPasswordView#ForgotPasswordView',
    )
    render(React.createElement(ForgotPasswordView))
    expect(screen.getByRole('link', { name: 'Pedir o link na loja' }).getAttribute('href')).toBe(
      '/forgot-password',
    )
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
