---
paths:
  - 'src/app/(app)/**/*.{tsx,css}'
  - 'src/components/**'
  - 'src/blocks/**'
  - 'src/heros/**'
  - 'src/providers/**'
  - 'src/app/*.{tsx,css}'
  - 'src/app/(app)/fonts.ts'
  - 'src/utilities/useHydrated.ts'
  - 'src/lib/imageUsages.ts'
  - 'src/lib/checkout/cardMessages.ts'
  - 'src/lib/order/situation.ts'
  - 'src/lib/order/withdrawalMessages.ts'
  - 'src/lib/order/withdrawalReasons.ts'
  - 'src/lib/shipping/messages.ts'
  - 'src/lib/rateLimit/messages.ts'
  - 'src/lib/turnstileMessages.ts'
  - 'src/lib/auth/passwordPolicy.ts'
  - 'src/lib/auth/accountRoute.ts'
  - 'src/lib/emailRule.ts'
  - 'src/lib/nameRule.ts'
  - 'src/lib/cart/mergeGuestCart.ts'
---

# Telas

Antes de mexer em tela, componente ou texto para o cliente, ler o mapa `docs/04-frontend/README.md` e a regra da tela em `docs/04-frontend/telas/`.

- Cor, raio, sombra, tipografia e camada só por token (`src/app/(app)/tokens.css`); espaço pela escala do Tailwind ou por token com nome, sem valor solto; breakpoint só o do Tailwind. Mudou cor: `pnpm contrast`.
- Ícone por `Icon` (`src/components/ui/icon.tsx`); imagem por `StoreImage` (`src/components/store/StoreImage.tsx`). Exceções: `docs/04-frontend/design-system.md` e `docs/04-frontend/imagens.md`. Os guardas de lint barram o resto só nas pastas de `tests/helpers/guardedFiles.mjs` (`docs/07-qualidade/guardas.md`); na conta, em Meus pedidos e nos heros, conferir à mão (P-1304).
- No painel (`src/components/admin/`, `BeforeDashboard`, `BeforeLogin`) vale a `.claude/rules/payload.md`: token, `Icon` e `StoreImage` são só da loja.
- Acessibilidade WCAG 2.2 AA (`docs/04-frontend/acessibilidade.md`): axe sem violações, alvo de toque de 44 px ou mais, sem rolagem lateral em 320 px.
- Texto para o cliente em português, sem inventar avaliação, número nem escassez (`docs/04-frontend/texto.md`, com a lista do que bloqueia a publicação). Frase nova ou mudada: ao dono antes de entrar em código ou teste.
- Formulário (Entrega, conta, CEP, contato): guias de boas práticas em `.claude/referencias/formularios-web/` (as regras de `docs/04-frontend/formularios.md` vencem).
- Skill de terceiro (`fixing-accessibility`): as regras de `docs/04-frontend/` vencem.
- Teste do componente em `tests/int/`; o e2e da tela pelo nome do arquivo em `tests/e2e/` (login, cadastro e conta estão em `frontend.e2e.spec.ts`; cabeçalho e rodapé, em `home.e2e.spec.ts`; senha nova e contato ainda não têm e2e).
- Testes no nível 2: os guardas de visual leem os arquivos, não os imports, e o `pnpm check` não os chama sozinho. Em `tests/int/`: `no-hardcoded-color`, `no-loose-scale`, `z-index-tokens`, `breakpoints`, `design-tokens`, `motion-tokens`, `no-admin-links`, `same-origin-api`, `product-href` e `category-href`.
- Mudança visual: screenshots em 1440 e 320 px no fim da etapa. Mudou componente que aparece no `/design-system`: rodar o teste de foto (`tests/e2e/design-system-visual.e2e.spec.ts`) e regerar as 2 referências (`docs/07-qualidade/testes.md`).

## React: o que o lint não pega, ou pega só em parte

- Prop de componente de servidor para `'use client'` chega inteira ao navegador: passar só os campos usados. Modelo: `src/components/Header/clientHeader.ts`.
- Resposta velha não vence a nova: depois de cada `await`, conferir se ainda é a mesma pergunta (mesmo CEP, mesma conta, mesma escolha) ou cancelar na limpeza do efeito.
- Efeito com escuta, relógio, pedido ou biblioteca de fora devolve a limpeza e aguenta montar duas vezes: o `next dev` faz isso (StrictMode).
- Carregando, vazio e falha são três telas, e a falha deixa tentar de novo. Exceção: cartão sem resposta, que pode ter cobrado: a tela nunca diz "tente de novo" (`.claude/rules/pagamento.md`).
- O que só o navegador sabe (`localStorage`, hora, largura) entra depois do 1º desenho: `useHydrated` (`src/utilities/useHydrated.ts`) ou `useSyncExternalStore`.
- Controle que some, trava ou vira outro com o foco nele: decidir para onde o foco vai, nunca o `<body>` (ajudante: `useFocusLeave` em `src/components/store/useFocusLeave.ts`). Este defeito já voltou várias vezes.
- Texto de fora nunca em `dangerouslySetInnerHTML`. Exceção: o JSON-LD, com o `<` escapado. Link do painel, só por `linkHref` ou `CMSLink` (`src/components/Link/index.tsx`).
