---
paths:
  - 'src/app/(app)/**/*.{tsx,css}'
  - 'src/components/**'
  - 'src/blocks/**'
  - 'src/heros/**'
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
