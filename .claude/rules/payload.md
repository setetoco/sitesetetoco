---
paths:
  - 'src/collections/**'
  - 'src/globals/**'
  - 'src/fields/**'
  - 'src/access/**'
  - 'src/payload.config.ts'
---

# Payload

- Usar a skill `payload` (`.claude/skills/payload/SKILL.md`) para coleção, campo, hook, acesso e consulta.
- Mudou coleção ou global: `pnpm generate:types`. Criou componente do painel: `pnpm generate:importmap`.
- Quem lê e escreve cada dado: `docs/03-arquitetura/controle-de-acesso.md`. Modelo de dados: `docs/03-arquitetura/modelo-de-dados.md`.
- Painel em português (rótulos e mensagens), slug em inglês (`docs/09-engenharia/convencoes.md`).
- Sem migrações até a etapa 16: o dev usa o ajuste automático do schema (D-0029, `docs/08-operacao/banco-e-migracoes.md`).
