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
  - 'src/components/admin/**'
  - 'src/components/BeforeDashboard/**'
  - 'src/components/BeforeLogin/**'
  - 'src/payments/jobs/**'
  - 'src/lib/rateLimit/table.ts'
  - 'src/lib/cacheTags.ts'
---

# Payload

- Usar a skill `payload` (`.claude/skills/payload/SKILL.md`) para coleção, campo, hook, acesso e consulta. Ela é genérica, e os exemplos dela não valem aqui quando discordam da loja:
  - nada de criar projeto (`create-payload-app`), MongoDB nem `push: false`;
  - o IP da cliente nunca vem direto do cabeçalho: para limite, `clientIp`; para mandar a um serviço, `clientAddress` (os dois em `src/lib/rateLimit/clientIp.ts`);
  - a mensagem de erro inesperado não vai ao navegador (a recusa em português, por `APIError` ou `ValidationError`, vai);
  - ninguém lê `users` além da própria conta e do admin;
  - o aviso de pagamento segue a regra de pagamento (`.claude/rules/pagamento.md`), não o exemplo de webhook dela.
- Versão instalada: a 3 (`package.json`). O Context7 já responde com partes da 4, em que o padrão do `overrideAccess` é o contrário: na dúvida, valem os tipos de `node_modules/payload`.
- Mudou dado que a vitrine, o menu ou o catálogo mostra: o hook limpa o cache, também ao apagar. Coleção sem rascunho e global: `revalidateTags` (`src/lib/cacheTags.ts`), mais o caminho `/` quando a home mostra o dado direto. Com rascunho: só quando o publicado muda, ao publicar, mudar ou despublicar (modelo: `src/collections/Products/revalidateShowcase.ts`; cuidado: o `previousDoc` é a última versão, que pode ser um rascunho e não o que está no ar, P-1422). Quem limpa o quê: `docs/03-arquitetura/cache.md`.
- Mudou coleção, global, campo, bloco, plugin ou tarefa da fila: `pnpm generate:types`. Criou, moveu ou renomeou componente do painel, ou mudou plugin ou recurso do editor: `pnpm generate:importmap`. Os dois arquivos gerados nunca se mudam à mão.
- Endpoint ou acesso novo, em qualquer coleção: seguir também `.claude/rules/seguranca.md`. Coleção com rascunho: `readVersions` só do admin.
- Quem lê e escreve cada dado: `docs/03-arquitetura/controle-de-acesso.md`. Modelo de dados: `docs/03-arquitetura/modelo-de-dados.md`, que muda no mesmo commit.
- Painel em português (rótulos e mensagens), slug em inglês (`docs/09-engenharia/convencoes.md`).
- Sem migrações até a etapa 16: o dev usa o ajuste automático do schema (D-0029, `docs/08-operacao/banco-e-migracoes.md`). Mudança de campo com dado que não pode se perder: skill `database-migrations`.
- Testes no nível 2: em `tests/int/`, os de acesso (`access`, `admin-only-internals`, `admin-preferences`, `trash-access`, `first-user-admin`), do painel (`admin-pt-br`, `admin-dates`, `admin-welcome`, `stock-field`, `stock-issue-alert`, `withdrawal-alert`, `seed-button`), de coleção e campo (`product-model`, `variant-options`, `shipping-data`, `stock-truth`, `catalog-lists`, `media-rules`, `search-index`), dos globais (`header-global`, `footer`, `catalog-settings`, `shipping-settings`) e do cache (`cache-tags`, `showcase`, `revalidate-page`).
