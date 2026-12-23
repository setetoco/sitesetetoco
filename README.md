# Loja 7 Toco

Loja online de artigos de Umbanda e Candomblé. Só Brasil, preços em reais, estoque físico. Ainda não está no ar.

## Onde está

A loja é construída em etapas. As etapas 1 a 10 estão prontas (Brasil, dados, fotos, design system, adaptador do Mercado Pago, home, catálogo e busca, página de produto, carrinho e frete). Depois veio a reorganização do repositório inteiro, camada por camada, terminando na etapa 11, o checkout com Pix e cartão, refeito e auditado; tudo foi para a `main` em 21/12/2026. A próxima etapa de construção é a 12 (e-mails de pedido). O estado de cada etapa está no [roadmap](docs/02-planejamento/roadmap.md).

## Stack

Next.js 16 e Payload 3 num app só (loja e painel), sobre Postgres. Pagamento pelo Mercado Pago, frete pelo Melhor Envio e ViaCEP, fotos no Cloudinary, anti-robô do Turnstile. Tailwind 4 e shadcn/ui na tela. Vitest e Playwright nos testes. Lista completa e versões em [stack](docs/09-engenharia/stack.md).

## Rodar na máquina

Requisitos: Node.js `^22.23.5 || ^24.22.3 || >=26.13.1`, pnpm (a versão fixa no `packageManager` do `package.json` é baixada sozinha) e Postgres local. O passo a passo (bancos, variáveis, primeira conta de admin) está em [desenvolvimento local](docs/08-operacao/desenvolvimento-local.md).

```bash
pnpm install
pnpm dev
```

A loja abre em `http://localhost:3000` e o painel em `http://localhost:3000/admin`.

## Comandos

| Comando                     | Faz                                                                    |
| --------------------------- | ---------------------------------------------------------------------- |
| `pnpm dev`                  | Loja e painel no modo de desenvolvimento                               |
| `pnpm build` / `pnpm start` | Build e servidor de produção                                           |
| `pnpm lint`                 | ESLint                                                                 |
| `pnpm exec tsc --noEmit`    | Tipos                                                                  |
| `pnpm exec knip`            | Código e dependência sem uso                                           |
| `pnpm test:int`             | Testes de unidade e integração (banco de teste, sem rede de terceiros) |
| `pnpm test:net`             | Testes que usam a internet (sandboxes e Cloudinary)                    |
| `pnpm test:e2e`             | Testes de ponta a ponta no navegador                                   |
| `pnpm test:sandbox`         | A compra inteira no navegador, no sandbox do Mercado Pago              |
| `pnpm test:perf`            | Metas de velocidade no build de produção                               |
| `pnpm contrast`             | Contraste das cores (WCAG)                                             |

Como cada suíte funciona: [testes](docs/07-qualidade/testes.md).

## Documentação

Toda a documentação está em português, em [`docs/`](docs/README.md), separada por assunto: produto, planejamento, arquitetura, frontend, backend, integrações, qualidade, operação, engenharia e decisões. Comece pelo [índice](docs/README.md).

## Regras que valem sempre

- Texto para o cliente em português do Brasil; dinheiro em reais (R$ 1.234,56).
- O pedido nasce só no servidor, a partir do pagamento lido no Mercado Pago; o valor é sempre recalculado no servidor.
- Segredo só no arquivo de ambiente, nunca em código, log ou commit ([variáveis](docs/08-operacao/ambiente.md)).
- Push, merge na `main` e PR só com o OK do dono ([git](docs/09-engenharia/git.md)).

## Origem

O projeto começou do template de e-commerce do Payload (MIT; aviso em [TERCEIROS.md](TERCEIROS.md)). O que ainda sobra dele está listado no [lançamento](docs/02-planejamento/lancamento.md) e é cobrado pelo `pnpm check:launch`.
