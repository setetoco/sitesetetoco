# Convenções de código

> Objetivo: como o código da loja é escrito e organizado. · Ler antes de: escrever ou revisar código. · Fonte de verdade de: formatação, nomes, pastas, o que é fácil de mudar, imports e formato de dinheiro e data.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

## Formatação e tipos

| Regra | Onde |
| --- | --- |
| Aspas simples, sem ponto e vírgula, vírgula no fim, linha de até 100 | `.prettierrc.json` |
| TypeScript `strict`; sem emitir arquivos (`noEmit`) | `tsconfig.json` |
| Imports do código por `@/` (= `src/`) entre pastas, e `./` ou `../` dentro do mesmo assunto; `scripts/`, por caminho relativo com `.ts`. A config do Payload: `@payload-config` em `src/`; nos testes, quase sempre `@/payload.config` | `paths` do `tsconfig.json` |
| `any`, `@ts-ignore` e objeto vazio como tipo dão aviso, não erro; variável sem uso dá aviso, menos com `_` no começo | `eslint.config.mjs` |

## Nomes

As três regras de nome (tokens em português, código em inglês, texto para o cliente em português) estão em [design system](../04-frontend/design-system.md), "Nomes". Os campos e os valores das respostas das rotas da loja são em português, como os de hoje (`estado: 'comprado'`, `precoCentavos`). Além delas, no código de hoje:

| O quê | Como | Exemplo |
| --- | --- | --- |
| Rotas da loja | Rota nova em português, minúsculas. Seguem em inglês, do modelo inicial: `/shop`, `/login`, `/logout`, `/create-account`, `/forgot-password`, `/reset-password`, `/account`, `/orders` e `/next/*`; e `/design-system`, que é da loja | `/carrinho`, `/checkout/entrega`, `/busca/sugestoes` |
| Coleções e globais do Payload | Slug em inglês (exceção: `orixas`, termo próprio); rótulo do painel em português | `products` "Produtos", `shipping` "Frete" |
| Arquivo de componente React | `PascalCase.tsx` ou pasta `PascalCase/index.tsx` (dois padrões convivem; D-0009 pede um só, P-2405). Em `src/components/ui/`, o arquivo é em minúscula (`button.tsx`), e parte dos componentes de navegador termina em `.client.tsx` | `src/components/store/StoreImage.tsx`, `src/components/Header/` |
| Arquivo de regra | `camelCase.ts` | `src/lib/cacheTags.ts` |
| Teste | `nome.int.spec.ts(x)`, `nome.net.spec.ts(x)`, `nome.e2e.spec.ts`, `nome.sandbox.spec.ts`, `nome.perf.spec.ts` ou `nome.prod.spec.ts`; nos `scripts/`, `nome.test.ts` ao lado do script | [testes](../07-qualidade/testes.md) |
| Comentário | Os da loja em português; os do template ainda em inglês | — |

## Pastas

Onde cada tipo de código mora e o que está fora da regra: [camadas](../03-arquitetura/camadas.md). Resumo:

| Pasta | Guarda |
| --- | --- |
| `src/app/(app)/` | Páginas e rotas da loja; `tokens.css` |
| `src/app/(payload)/` | Painel e API do Payload, gerados pelo Payload. A rota `/api` tem duas mudanças da loja (`withApiGuard` e `maxDuration`): se o Payload a regerar, refazer as duas; o `custom.scss` também é da loja |
| `src/collections/`, `src/globals/`, `src/fields/`, `src/access/` | Modelo de dados e acesso |
| `src/payments/mercadopago/` | Adaptador do Mercado Pago |
| `src/lib/` | Regras de negócio sem tela |
| `src/components/` | Telas; peças comuns em `store/` e `ui/` |
| `src/plugins/` | Configuração dos plugins e plugins próprios |
| `tests/` | `int`, `net`, `e2e`, `sandbox`, `perf`, `helpers` e `fixtures` |
| `scripts/` | `brand`, `check`, `contrast`, `launch`, `backfill-search-index.ts` e `mp-test-account.ts` |

## Fácil de mudar depois

Regra do dono para toda etapa (10/11/2026): texto e dado que muda por produto é campo do painel; visual é token de `tokens.css` ou componente compartilhado; regra repetida é uma função só. O que só muda por código é dito ao dono.

## Imports obrigatórios

Toast, cache, ícone e foto têm um caminho só, cobrado pelo ESLint: tabela em [guardas](../07-qualidade/guardas.md), "Imports proibidos".

## Dinheiro, datas e números

| O quê | Regra | Onde |
| --- | --- | --- |
| Dinheiro | Inteiro em centavos (como o plugin de e-commerce guarda); na tela, `formatBRL` ("R$ 1.234,56") | `src/lib/locale.ts` |
| Valor cobrado | Sempre recalculado no servidor a partir do banco | [regras de negócio](../01-produto/regras-de-negocio.md) |
| Data e hora | Fuso `America/Sao_Paulo` (`TIME_ZONE`), idioma `pt-BR` (`LOCALE`) | `src/lib/locale.ts` |
| Contagem | `formatCount` ("1.234") | `src/lib/locale.ts` |

## Erros e logs

- Log nunca leva segredo nem dado pessoal; erro vai ao log por `safeErrorFields` (nome e código) e, quando o log precisa dizer onde olhar, por `failedFields` (só os nomes do que o erro recusou). Regras e exceções: [segurança](../03-arquitetura/seguranca.md).
- Mensagem para o cliente em português, sem detalhe técnico ([texto](../04-frontend/texto.md)).
- Variável de ambiente faltando para na subida com o nome, nunca o valor ([variáveis](../08-operacao/ambiente.md)).

## Código gerado

| Arquivo | Gerado por | Mexer à mão |
| --- | --- | --- |
| `src/payload-types.ts` | `pnpm generate:types` | Nunca |
| `src/app/(payload)/admin/importMap.js` | `pnpm generate:importmap` | Nunca |
| `public/brand/`, `public/icon.svg`, `public/favicon.ico`, `public/apple-icon.png`, `src/app/(app)/themeColor.generated.ts`, `src/components/brand/logoGeometry.generated.ts` | `pnpm brand` | Nunca: mudar `src/lib/brand.ts` ou os tokens e regerar |
