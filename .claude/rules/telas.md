---
paths:
  - 'src/app/(app)/**/*.{tsx,css}'
  - 'src/components/**'
  - 'src/blocks/**'
  - 'src/heros/**'
  - 'src/providers/**'
  - 'src/app/*.{tsx,css}'
---

# Telas

Antes de mexer em tela, componente ou texto para o cliente, ler o mapa `docs/04-frontend/README.md` e a regra da tela em `docs/04-frontend/telas/`.

- Cor, espaço e fonte só por token (`src/app/(app)/tokens.css`). Mudou cor: `pnpm contrast`.
- Ícone por `Icon` (`src/components/ui/icon.tsx`); imagem por `StoreImage` (`src/components/store/StoreImage.tsx`). Os guardas de lint barram o resto (`docs/07-qualidade/guardas.md`).
- Acessibilidade WCAG 2.2 AA (`docs/04-frontend/acessibilidade.md`): axe sem violações, alvo de toque de 44 px ou mais, sem rolagem lateral em 320 px.
- Texto para o cliente em português, sem inventar avaliação, número nem escassez (`docs/04-frontend/texto.md`).
- Formulário (Entrega, conta, CEP): guias de boas práticas em `.claude/referencias/formularios-web/` (as regras de `docs/04-frontend/formularios.md` vencem).
- Skill de terceiro (`fixing-accessibility`): as regras de `docs/04-frontend/` vencem.
- Teste do componente em `tests/int/`; o e2e da tela pelo nome do arquivo em `tests/e2e/`.
- Mudança visual: screenshots em 1440 e 320 px no fim da etapa.

## React: o que o lint não pega

- Prop de componente de servidor para `'use client'` chega inteira ao navegador: passar só os campos usados. Modelo: `src/components/Header/clientHeader.ts`.
- Resposta velha não vence a nova: depois de cada `await`, conferir se ainda é a mesma pergunta (mesmo CEP, mesma conta, mesma escolha) ou cancelar na limpeza do efeito.
- Efeito com escuta, relógio, pedido ou biblioteca de fora devolve a limpeza e aguenta montar duas vezes: o `next dev` faz isso (StrictMode).
- Carregando, vazio e falha são três telas, e a falha deixa tentar de novo.
- O que só o navegador sabe (`localStorage`, hora, largura) entra depois do 1º desenho: `useHydrated` (`src/utilities/useHydrated.ts`) ou `useSyncExternalStore`.
- Controle que some, trava ou vira outro com o foco nele: decidir para onde o foco vai, nunca o `<body>`. Este defeito já voltou várias vezes.
- Texto de fora nunca em `dangerouslySetInnerHTML`. Exceção: o JSON-LD, com o `<` escapado. Link do painel, só por `linkHref` ou `CMSLink` (`src/components/Link/index.tsx`).
