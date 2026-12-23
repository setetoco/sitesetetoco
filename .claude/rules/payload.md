---
paths:
  - 'src/collections/**'
  - 'src/globals/**'
  - 'src/fields/**'
  - 'src/access/**'
  - 'src/blocks/**/config.ts'
  - 'src/plugins/**'
  - 'src/endpoints/**'
  - 'src/payload.config.ts'
---

# Payload

- Usar a skill `payload` (`.claude/skills/payload/SKILL.md`) para coleção, campo, hook, acesso e consulta. Ela é genérica, e os exemplos dela não valem aqui quando discordam da loja:
  - nada de criar projeto (`create-payload-app`), MongoDB nem `push: false`;
  - o IP da cliente vem de `clientIp` (`src/lib/rateLimit/clientIp.ts`), nunca direto do cabeçalho;
  - a mensagem do erro não vai ao navegador;
  - ninguém lê `users` além da própria conta e do admin;
  - o aviso de pagamento segue a regra de pagamento (`.claude/rules/pagamento.md`), não o exemplo de webhook dela.
- Mudou coleção ou global: `pnpm generate:types`. Criou componente do painel: `pnpm generate:importmap`.
- Quem lê e escreve cada dado: `docs/03-arquitetura/controle-de-acesso.md`. Modelo de dados: `docs/03-arquitetura/modelo-de-dados.md`.
- Painel em português (rótulos e mensagens), slug em inglês (`docs/09-engenharia/convencoes.md`).
- Sem migrações até a etapa 16: o dev usa o ajuste automático do schema (D-0029, `docs/08-operacao/banco-e-migracoes.md`).
