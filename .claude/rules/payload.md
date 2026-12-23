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
- Versão instalada: a 3 (`package.json`). O Context7 já responde com partes da 4, em que o padrão do `overrideAccess` é o contrário: na dúvida, valem os tipos de `node_modules/payload`.
- Mudou dado que a vitrine, o menu ou o catálogo mostra: o hook limpa o cache, também ao apagar. Coleção sem rascunho: `revalidateTags` (`src/lib/cacheTags.ts`). Com rascunho: só quando o publicado muda, ao publicar, mudar ou despublicar (modelo: `src/collections/Products/revalidateShowcase.ts`). Quem limpa o quê: `docs/03-arquitetura/cache.md`.
- Mudou coleção ou global: `pnpm generate:types`. Criou componente do painel: `pnpm generate:importmap`.
- Quem lê e escreve cada dado: `docs/03-arquitetura/controle-de-acesso.md`. Modelo de dados: `docs/03-arquitetura/modelo-de-dados.md`.
- Painel em português (rótulos e mensagens), slug em inglês (`docs/09-engenharia/convencoes.md`).
- Sem migrações até a etapa 16: o dev usa o ajuste automático do schema (D-0029, `docs/08-operacao/banco-e-migracoes.md`).
