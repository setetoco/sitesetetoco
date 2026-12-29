import path from 'path'
import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { fileURLToPath } from 'url'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache, refreshProductPage } from '../helpers/devCache'
import { seedUser } from '../helpers/seedUser'
import { shippingData } from '../helpers/shippingData'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'
import { knownSignupCode } from '../helpers/emailCode'
import { fakeTurnstile } from '../helpers/fakeTurnstile'
import { cookieToken } from '../helpers/session'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

test.describe('Frontend', () => {
  let page: Page
  const baseURL = STORE_URL
  const mediaURL = `${baseURL}/admin/collections/media`
  const adminEmail = 'admin@test.com'
  const adminPassword = 'admin'
  const userEmail = 'user@test.com'
  const userPassword = 'senha-de-teste'
  const startedAt = new Date()
  /** Token do admin do `beforeAll`, para a API REST (ver `createVariantsAndProducts`). */
  let adminToken = ''

  test.beforeAll(async ({ browser, request }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
    test.setTimeout(90_000)
    const context = await browser.newContext()
    page = await context.newPage()
    await createUserAndLogin(request, adminEmail, adminPassword)
    await createVariantsAndProducts(page, request)
    // Teste que falha reinicia o worker: o `afterAll` apaga os produtos (API local, sem
    // revalidar) e este `beforeAll` os recria com ids novos. A página do produto guardada com o
    // id apagado o mandaria ao carrinho, que o recusa. Criar pela API REST já expira a tag
    // `catalog` na hora (`{ expire: 0 }`, revalidateShowcase.ts); regravar aqui ficou do tempo
    // do `'max'` e também compila as rotas no dev.
    await refreshDevCache(request)
    for (const slug of ['test-product', 'test-product-variants', 'no-inventory-product']) {
      expect(await refreshProductPage(request, slug), slug).toBe(200)
    }
  })

  test.afterAll(async () => {
    await deleteDocsCreatedSince(startedAt)
  })

  test('can go on homepage', async ({ page }) => {
    const response = await page.goto(baseURL)
    expect(response?.status()).toBe(200)

    const header = page.getByRole('banner')
    await expect(header).toBeVisible()

    const homeLink = header.getByRole('link', { name: 'Loja 7 Toco' })
    await expect(homeLink).toHaveAttribute('href', '/')
  })

  test('can sign up and subsequently login', async ({ page }) => {
    await logoutAndExpectSuccess(page)
    // O anti-robô do cadastro: o Turnstile falso (nada vai à rede da Cloudflare pela tela).
    await fakeTurnstile(page)

    await page.goto(`${baseURL}/create-account`)
    const main = page.getByRole('main')
    const email = `test-${Date.now()}@test.com`
    const password = 'senha-de-teste'

    await expectHydrated(main.getByRole('button', { name: 'Criar conta', exact: true }))
    await main.getByLabel('Nome completo').fill('Cliente de Teste')
    await main.getByLabel('E-mail', { exact: true }).fill(email)
    await main.getByLabel('Senha', { exact: true }).fill(password)
    await main.getByRole('button', { name: 'Criar conta', exact: true }).click()

    // O código vai por e-mail; aqui, um código conhecido no lugar do que o cadastro gravou.
    await expect(main.getByRole('heading', { name: 'Confirme o seu e-mail' })).toBeFocused()
    const code = await knownSignupCode(email)
    await main.getByLabel('Código', { exact: true }).fill(code)
    await main.getByRole('button', { name: 'Confirmar e entrar' }).click()
    await page.waitForURL(/\/account/)

    await logoutAndExpectSuccess(page)
    await loginFromUI(page, email, password)
  })

  // O passo do código como ele volta depois de recarregar (o cadastro guardado na aba), com um
  // e-mail sem onde quebrar: num celular de 320 px a frase não pode empurrar a página para o lado.
  test('passo do código em 320 px com um e-mail comprido: sem rolagem lateral', async ({
    page,
  }) => {
    await fakeTurnstile(page)
    const email = `${'cliente.com.um.nome.bem.comprido'.repeat(2)}@um-dominio-bem-comprido.example.com`
    await page.addInitScript(
      (pending) => sessionStorage.setItem('conta_cadastro', pending),
      JSON.stringify({ name: 'Cliente de Teste', email }),
    )
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(`${baseURL}/create-account`)
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: 'Confirme o seu e-mail' })).toBeVisible()
    await expect(main).toContainText(email)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('can add products to cart', async ({ page }) => {
    await addToCartAndConfirm(page, {
      productName: 'Test Product',
      productSlug: 'test-product',
    })
  })

  test('can add product with variant to cart', async ({ page }) => {
    await addToCartAndConfirm(page, {
      productName: 'Test Product With Variants',
      productSlug: 'test-product-variants',
      variant: 'Payload',
    })
  })

  test('can remove products from cart', async ({ page }) => {
    await addToCartAndConfirm(page, {
      productName: 'Test Product',
      productSlug: 'test-product',
    })

    await removeFromCartAndConfirm(page)
  })

  test('can remove products with variants from cart', async ({ page }) => {
    await addToCartAndConfirm(page, {
      productName: 'Test Product With Variants',
      productSlug: 'test-product-variants',
      variant: 'Payload',
    })

    await removeFromCartAndConfirm(page)
  })

  test('should retain cart content on hard refresh', async ({ page }) => {
    await addToCartAndConfirm(page, {
      productName: 'Test Product',
      productSlug: 'test-product',
    })

    await page.reload()

    await page.getByRole('button', { name: 'Carrinho, 1 item' }).click()

    const productInCart = page
      .getByRole('dialog', { name: 'Seu carrinho' })
      .getByText('Test Product')
      .first()
    await expect(productInCart).toBeVisible()
  })

  test('can view and sort via shop page', async ({ page }) => {
    // Filtros e ordem vivem na /shop (o catálogo novo, etapa 7). Só os em estoque: esgotado
    // vai para o fim em qualquer ordem.
    await page.goto(`${baseURL}/shop?disp=em-estoque`)

    const productCard = page.locator(`main a[href="/produto/test-product"]`).first()
    await productCard.waitFor({ state: 'visible' })
    await expect(productCard).toBeVisible()

    await page.getByRole('combobox', { name: 'Ordenar por' }).click()
    await page.getByRole('option', { name: 'Menor preço' }).click()
    await expect(page).toHaveURL(/\/shop\?disp=em-estoque&ordem=menor-preco$/)
    await productCard.waitFor({ state: 'visible' })

    // "R$ 1.234,56" -> 1234.56. Cada card tem dois preços (ProductCard): o principal e a
    // linha "R$ … no Pix" logo abaixo; só o principal entra na ordem.
    const priceTexts = await page
      .locator('main article p > .tnum')
      .filter({ hasNotText: 'no Pix' })
      .allTextContents()
    const prices = priceTexts.map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')))
    expect(prices.length).toBeGreaterThan(1)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  test('authenticated users can view account', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    await page.goto(`${baseURL}/account`)

    const heading = page.locator('h1').first()
    await expect(heading).toHaveText('Minha conta')
  })

  test('authenticated users can update their name', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    // O formulário se refaz quando o usuário chega (`/api/users/me`): o que for digitado
    // antes some. Espera essa leitura e o campo ligado ao React, não a rede parar (P-2010).
    const me = page.waitForResponse((r) => r.url().includes('/api/users/me') && r.ok())
    await page.goto(`${baseURL}/account`)

    const heading = page.locator('h1').first()
    await expect(heading).toHaveText('Minha conta')
    await me

    const nameInput = page.getByRole('main').getByLabel('Nome completo', { exact: true })
    const newName = `Test User`
    await expectHydrated(nameInput)
    await expect(async () => {
      await nameInput.fill(newName)
      await expect(nameInput).toHaveValue(newName, { timeout: 1_000 })
    }).toPass()

    await page.getByRole('main').getByRole('button', { name: 'Salvar nome' }).click()

    const successMessage = page.getByText('Nome salvo.')
    await expect(successMessage).toBeVisible()
  })

  test('authenticated users can view orders page', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    await page.goto(`${baseURL}/orders`)

    const heading = page.locator('h1').first()
    await expect(heading).toHaveText('Meus pedidos')
  })

  test('authenticated customers cannot access /admin', async ({ page }) => {
    await createUserAndLogin(page.request, userEmail, userPassword, false)
    await page.goto(`${baseURL}/admin`)
    const heading = page.locator('h1').first()
    await expect(heading).toContainText('Não autorizado')
  })

  test('Admins can update and view prices on products', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    await page.goto(`${baseURL}/admin/collections/products`)
    // O clique antes de a lista hidratar se perde e não navega: espera o link ligado ao React.
    const testProductLink = page.getByRole('link', { name: 'Test Product', exact: true })
    await expectHydrated(testProductLink)
    await testProductLink.click()

    const productDetailsButton = page.getByRole('button', { name: 'Detalhes do produto' })
    await productDetailsButton.click()

    const priceInput = page.locator('input.formattedPriceInput[placeholder="0.00"]')
    await priceInput.fill('20.00')

    await saveAndConfirmSuccess(page)
  })

  test('Admins can update and view prices on variants', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    await page.goto(`${baseURL}/admin/collections/variants`)
    const testProductWithVariantsLink = page.getByRole('link', {
      name: 'Test Product With Variants — Payload',
      exact: true,
    })
    await expectHydrated(testProductWithVariantsLink)
    await testProductWithVariantsLink.click()

    const variantPriceInput = page.locator('input.formattedPriceInput[placeholder="0.00"]').first()
    await variantPriceInput.fill('25.00')

    await saveAndConfirmSuccess(page)
  })

  test('Admins can create new products with new variants', async ({ page }) => {
    await loginFromUI(page, adminEmail, adminPassword)

    await page.goto(`${baseURL}/admin/collections/products/create`)
    const titleInput = page.locator('input#field-title')
    await titleInput.fill('New Product with Variants')
    const slugInput = page.locator('input#field-slug')
    await page.getByRole('button', { name: 'Desbloquear' }).click()
    await slugInput.fill('new-product-with-variants')
    // Gallery is an array field: add a row before choosing an image.
    await page.getByRole('button', { name: 'Adicionar Foto' }).click()
    const chooseFromExistingButton = page.getByRole('button', {
      name: 'Escolher entre os existentes',
    })
    await chooseFromExistingButton.click()
    const firstFileButton = page.locator('button.default-cell__first-cell').first()
    await firstFileButton.click()

    const productDetailsButton = page.getByRole('button', { name: 'Detalhes do produto' })
    await productDetailsButton.click()

    // Publicar exige preço ativo e > 0 (src/fields/price.ts): preço base do produto.
    const priceEnabled = page.locator('input#field-priceInBRLEnabled')
    if (!(await priceEnabled.isChecked())) await priceEnabled.check()
    await page.locator('input.formattedPriceInput[placeholder="0.00"]').first().fill('10.00')

    const enableVariantsCheckbox = page.locator('input#field-enableVariants')
    await enableVariantsCheckbox.check()

    // create a new variant type
    const addNewVariantTypeButton = page.locator(
      'button.relationship-add-new__add-button.doc-drawer__toggler[aria-label="Adicionar novo Tipo de variante"]',
    )
    await addNewVariantTypeButton.click()

    const variantTypeNameInput = page.locator('input#field-name')
    await variantTypeNameInput.fill('Pattern')
    const variantTypeLabelInput = page.locator('input#field-label')
    await variantTypeLabelInput.fill('Pattern')

    const saveButton = page.getByRole('button', { name: 'Salvar', exact: true })
    await saveButton.click()

    // create a new variant option
    const createVariantOptionButton = page.getByRole('button', {
      name: 'Criar novo(a) Opção de variante',
      exact: true,
    })
    await createVariantOptionButton.click()

    const variantOptionValueInput = page.locator('input#field-value')
    await variantOptionValueInput.fill('listrado')
    const variantOptionLabelInput = page
      .getByRole('dialog', { name: /variantOptions/i })
      .locator('input#field-label')
    await variantOptionLabelInput.fill('Listrado')
    await saveButton.nth(1).click()

    const closeButton = page.getByRole('button', { name: 'Fechar' }).nth(1)
    await closeButton.click()

    // Só sai do admin depois que o produto foi PUBLICADO: navegar antes cancela ou atrasa o
    // salvamento, e a vitrine abre sem ele (era o teste instável). Autosave de rascunho e
    // `/api/products/access/:id` também são POST/PATCH: só o pedido com `_status: published` vale.
    const saved = page.waitForResponse(
      (r) =>
        ['POST', 'PATCH'].includes(r.request().method()) &&
        /\/api\/products(?:\/\d+)?$/.test(new URL(r.url()).pathname) &&
        /"_status":"published"/.test(r.request().postData() ?? ''),
    )
    const publishChangesButton = page.getByRole('button', { name: 'Publicar alterações' })
    await publishChangesButton.click()
    expect((await saved).ok()).toBe(true)

    // Sem nenhuma variação criada, o produto novo está esgotado, e a vitrine põe os esgotados
    // depois de todos os disponíveis (src/lib/catalog/query.ts): procura página a página.
    // Publicar expira a tag `catalog` na hora (`{ expire: 0 }`): a 1ª visita já traz a lista
    // nova. O `toPass` que repete a busca toda ficou do tempo do `'max'` (a 1ª visita recebia a
    // lista antiga).
    const newProductCard = page.locator(`a[href="/produto/new-product-with-variants"]`).first()
    const nextPage = page.getByRole('link', { name: 'Próxima página' })
    await expect(async () => {
      await page.goto(`${baseURL}/shop`)
      for (let pagina = 1; !(await newProductCard.isVisible()); pagina++) {
        expect(await nextPage.count(), `fora das ${pagina} páginas da /shop`).toBe(1)
        await page.goto(`${baseURL}/shop?pagina=${pagina + 1}`)
      }
    }).toPass()
    await expect(newProductCard).toBeVisible()
  })

  test('should disable add to cart when product has no inventory', async ({ page }) => {
    await page.goto(`${baseURL}/produto/no-inventory-product`)
    const soldOutButton = page.getByRole('button', { name: 'Esgotado' })
    // Bloqueado por aria-disabled: segue focável (docs/04-frontend/componentes.md, Componentes 3).
    await expect(soldOutButton).toHaveAttribute('aria-disabled', 'true')
  })

  async function createUserAndLogin(
    request: APIRequestContext,
    email: string,
    password: string,
    isAdmin: boolean = true,
  ) {
    const data = {
      email,
      password,
    }

    // `POST /api/users` é só do admin; a conta nasce pela Local API (já confirmada).
    await seedUser(data, isAdmin ? ['admin'] : ['customer'])

    const login = await request.post(`${baseURL}/api/users/login`, {
      data: {
        email,
        password,
      },
    })
    if (isAdmin) adminToken = cookieToken(login)
  }

  async function createVariantsAndProducts(page: Page, request: APIRequestContext) {
    // Pelo token, como um cliente da API: o cookie de login só vale vindo da própria loja (a
    // lista `csrf` do Payload), e o pedido do Playwright não manda `Origin`.
    const adminAuth = { Authorization: `JWT ${adminToken}` }
    const variantType = await request.post(`${baseURL}/api/variantTypes`, {
      headers: adminAuth,
      data: {
        name: 'brand',
        label: 'Brand',
      },
    })

    const variantTypeID = (await variantType.json()).doc.id

    const brands = [
      { label: 'Payload', value: 'payload' },
      { label: 'Figma', value: 'figma' },
    ]

    const [payload, figma] = await Promise.all(
      brands.map((option) =>
        request.post(`${baseURL}/api/variantOptions`, {
          headers: adminAuth,
          data: {
            ...option,
            variantType: variantTypeID,
          },
        }),
      ),
    )

    const payloadVariantID = (await payload.json()).doc.id
    const figmaVariantID = (await figma.json()).doc.id

    await loginFromUI(page, adminEmail, adminPassword)
    await page.goto(`${mediaURL}/create`)
    const fileInput = page.locator('input[type="file"]')
    const altInput = page.locator('input[name="alt"]')
    const filePath = path.resolve(dirname, '../fixtures/foto-1200x900.webp')
    await fileInput.setInputFiles(filePath)
    await altInput.fill('Imagem de teste')
    // O id vem da resposta do envio: o toast e o endereço novo esperam o dev montar a tela da
    // mídia, que já passou de 5 s com o 201 respondido.
    const uploaded = page.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/media',
    )
    await page.locator('#action-save').click()
    const upload = await uploaded
    expect(upload.status()).toBe(201)
    // Relação com mídia: o Payload exige o id numérico (string é recusada na API).
    const imageID: number = (await upload.json()).doc.id

    const productWithVariants = await request.post(`${baseURL}/api/products`, {
      headers: adminAuth,
      data: {
        title: 'Test Product With Variants',
        slug: 'test-product-variants',
        enableVariants: true,
        variantTypes: [variantTypeID],
        inventory: 100,
        _status: 'published',
        gallery: [{ image: imageID }],
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
    })

    const createdWithVariants = await productWithVariants.json()
    if (!createdWithVariants.doc)
      throw new Error(`Produto com variações não criado: ${JSON.stringify(createdWithVariants)}`)
    const productID = createdWithVariants.doc.id

    await request.post(`${baseURL}/api/variants`, {
      headers: adminAuth,
      data: {
        product: productID,
        variantType: variantTypeID,
        options: [payloadVariantID],
        priceInBRLEnabled: true,
        priceInBRL: 1000,
        inventory: 50,
        _status: 'published',
        ...shippingData(),
      },
    })

    await request.post(`${baseURL}/api/variants`, {
      headers: adminAuth,
      data: {
        product: productID,
        variantType: variantTypeID,
        options: [figmaVariantID],
        priceInBRLEnabled: true,
        priceInBRL: 1000,
        inventory: 50,
        _status: 'published',
        ...shippingData(),
      },
    })

    // Mais caro que o produto com variações e criado depois dele: a "Relevância" (mais novos
    // primeiro) o põe na frente, e só "Menor preço" o manda para trás (a ordem é testada).
    await request.post(`${baseURL}/api/products`, {
      headers: adminAuth,
      data: {
        title: 'Test Product',
        slug: 'test-product',
        ...shippingData(),
        inventory: 100,
        _status: 'published',
        gallery: [{ image: imageID }],
        priceInBRLEnabled: true,
        priceInBRL: 1200,
      },
    })

    await request.post(`${baseURL}/api/products`, {
      headers: adminAuth,
      data: {
        title: 'No Inventory Product',
        slug: 'no-inventory-product',
        ...shippingData(),
        inventory: 0,
        _status: 'published',
        gallery: [{ image: imageID }],
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
    })
  }

  async function logoutAndExpectSuccess(page: Page) {
    // Aberta pelo endereço, a tela pergunta (D-0052): sai com o clique.
    await page.goto(`${baseURL}/logout`)
    await page.getByRole('main').getByRole('button', { name: 'Sair da conta' }).click()
    // Saiu agora ou já estava fora (o 1º passo de um teste): os dois são sucesso.
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      /^Você (saiu|já tinha saído) da sua conta\.$/,
    )
  }

  async function loginFromUI(page: Page, email: string, password: string) {
    const main = page.getByRole('main')
    const submitButton = main.getByRole('button', { name: 'Entrar', exact: true })

    await page.goto(`${baseURL}/login`)
    await expectHydrated(submitButton)
    await main.getByLabel('E-mail', { exact: true }).fill(email)
    await main.getByLabel('Senha', { exact: true }).fill(password)
    await submitButton.click()
    // Sem destino, o admin vai ao painel e a cliente à conta (`destination.ts`, passo 3.6.2).
    await page.waitForURL(email === adminEmail ? /\/admin/ : /\/account/)
  }

  async function addToCartAndConfirm(
    page: Page,
    {
      productName,
      productSlug,
      variant,
    }: {
      productName: string
      productSlug: string
      variant?: string
    },
  ) {
    await page.goto(`${baseURL}/shop`)
    await expect(page).toHaveURL(/\/shop/)

    const productCard = page.locator(`a[href="/produto/${productSlug}"]`).first()
    await productCard.waitFor({ state: 'visible' })
    await productCard.click()
    // Os cards do catálogo também têm "Adicionar ao carrinho": só segue na página do
    // produto, já hidratada (antes disso o clique no botão não faz nada).
    await page.waitForURL(new RegExp(`/produto/${productSlug}$`))
    await expectHydrated(page.getByRole('button', { name: 'Adicionar ao carrinho' }))

    if (variant) {
      const variantOption = page.getByRole('radio', { name: variant })
      await variantOption.waitFor({ state: 'visible' })
      await variantOption.click()
    }

    const addToCartButton = page.getByRole('button', { name: 'Adicionar ao carrinho' })
    await expect(addToCartButton).toBeVisible()
    await addToCartButton.click()

    const cartButton = page.getByRole('button', { name: 'Carrinho, 1 item' })
    await expect(cartButton).toBeVisible()
    await cartButton.click()

    const productInCart = page
      .getByRole('dialog', { name: 'Seu carrinho' })
      .getByText(productName, { exact: false })
      .first()
    await expect(productInCart).toBeVisible()
  }

  async function removeFromCartAndConfirm(page: Page) {
    const removeButton = page
      .getByRole('dialog', { name: 'Seu carrinho' })
      .getByRole('button', { name: /^Remover / })
    await expect(removeButton).toBeVisible()
    await removeButton.click()

    const emptyCartMessage = page.getByRole('heading', { name: 'Seu carrinho está vazio' })
    await expect(emptyCartMessage).toBeVisible()
  }

  async function saveAndConfirmSuccess(page: Page) {
    const saveButton = page.locator('#action-save')
    await saveButton.click()

    const successMessage = page.getByText('Atualizado com sucesso.')
    await expect(successMessage).toBeVisible()
  }
})
