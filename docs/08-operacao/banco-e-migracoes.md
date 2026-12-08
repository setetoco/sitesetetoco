# Banco e migrações

> Objetivo: como o banco existe hoje em cada ambiente e como o schema chega a ele. · Ler antes de: criar banco, mudar coleção ou global, ou preparar a produção. · Fonte de verdade de: bancos, schema automático e migrações.
> Conferido contra o código em: 2026-12-08, commit 73e07d0.

## Bancos

| Ambiente | Banco | Observação |
| --- | --- | --- |
| Dev | `sitesetetoco_dev`, Postgres 18 local | Provisório (D-0007) |
| Testes | `sitesetetoco_test`, Postgres 18 local | Provisório; a guarda `loadTestEnv` impede usar o banco do dev ([testes](../07-qualidade/testes.md)) |
| Produção | Neon | Nasce pelas migrações; nada é copiado do dev (D-0007) |

Por que local: a cota grátis de transferência do Neon (5 GB/mês) estourou em 12/11/2026 e o banco ficou suspenso até 01/12/2026. O dono decidiu (24/11/2026) usar o Postgres local enquanto a loja é construída. Fica para o fim decidir se os testes automáticos vão para o Neon.

### Preparar um banco local

- Um papel só para `localhost`, dono dos dois bancos.
- A extensão `pg_trgm` é criada pelo próprio adaptador ao conectar (`extensions: ['pg_trgm']` em `src/payload.config.ts`): o papel precisa de permissão para criar extensão.
- Só no dev e nos testes: `ALTER DATABASE <banco> SET synchronous_commit = off`. Cada commit levava ~160 ms no disco da máquina do dono; com `off` uma queda pode perder os últimos milissegundos, sem corromper. Nunca na produção.
- Banco vazio: o primeiro usuário criado vira admin (`ensureFirstUserIsAdmin`).

## Schema hoje: ajuste automático

Não há migrações ainda: não existe pasta de migrações em `src/`. O adaptador do Payload ajusta o schema sozinho ao conectar (`pushDevSchema`), com três condições, conferidas no `connect` de `@payloadcms/db-postgres` 3.92.1:

- `NODE_ENV` diferente de `production`;
- `PAYLOAD_MIGRATING` diferente de `true`;
- `push` não desligado no adaptador (a loja não mexe nele).

Consequências:

- `pnpm dev`, o `test:int`, o `test:net` e o e2e ajustam o banco que usam.
- `pnpm build` e `pnpm start` (produção) não ajustam nada. No `test:perf`, quem ajusta o banco de teste é o seed que roda antes do build (`tests/helpers/seedHomeCli.ts`, fora de produção).
- Dois processos ajustando o mesmo banco ao mesmo tempo brigam. Por isso o Vitest roda um arquivo por vez e o e2e um worker só (D-0008).
- Mudança que pode perder dados (ex.: campo removido de uma coleção): o adaptador avisa e pergunta no terminal antes de aplicar; a resposta padrão é "não", que encerra o processo. Aceitar apaga a coluna com os dados.

## Migrações (etapa 16)

O que falta está nas [pendências](../02-planejamento/pendencias.md), etapa 16 (P-1601 bloqueia o lançamento). Em resumo: criar as migrações a partir do schema, rodá-las na produção (o adaptador roda `prodMigrations` na subida quando estão configuradas) e só depois ligar o paralelo no e2e (P-2006).

## Índice da busca

O índice GIN `gin_trgm_ops` do texto de busca entra pelo `afterSchemaInit` (`searchTextIndex`), junto com o schema. Detalhes em [busca](../03-arquitetura/fluxos/busca.md).

## Backup

Backup e recuperação do banco de produção: P-1706.
