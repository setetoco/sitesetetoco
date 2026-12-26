# Banco e migrações

> Objetivo: como o banco existe hoje em cada ambiente e como o schema chega a ele. · Ler antes de: criar banco, mudar coleção ou global, ou preparar a produção. · Fonte de verdade de: bancos, schema automático e migrações.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Bancos

| Ambiente | Banco | Observação |
| --- | --- | --- |
| Dev | `sitesetetoco_dev`, Postgres 18 local | Provisório (D-0007) |
| Testes | `sitesetetoco_test`, Postgres 18 local | Provisório; a guarda `loadTestEnv` impede usar o banco do dev ([testes](../07-qualidade/testes.md)) |
| CI | `sitesetetoco_test`, Postgres 16.15 de serviço | Novo em cada máquina da rodada, ajustado pelos próprios testes ([testes](../07-qualidade/testes.md#ci)) |
| Produção | Neon | Nasce pelas migrações; nada é copiado do dev (D-0007) |
| Nuvem (threads do projeto) | Postgres da própria nuvem, ligado à mão | Só para o `test:int`, o `knip` e o e2e à mão ([desenvolvimento local](desenvolvimento-local.md#nuvem-threads-do-projeto)) |

Por que local: a cota grátis de transferência do Neon (5 GB/mês) estourou com o desenvolvimento e os testes; o Postgres local vale enquanto a loja é construída (D-0007). Fica para o fim decidir se os testes automáticos vão para o Neon.

### Preparar um banco local

- Um papel só para `localhost`, dono dos dois bancos.
- A extensão `pg_trgm` é criada pelo próprio adaptador ao conectar (`extensions: ['pg_trgm']` em `src/payload.config.ts`): o papel precisa de permissão para criar extensão.
- Só no dev e nos testes: `ALTER DATABASE <banco> SET synchronous_commit = off`. Cada commit levava ~160 ms no disco da máquina do dono; com `off` uma queda pode perder os últimos milissegundos, sem corromper. Nunca na produção.
- Nome de banco errado no endereço não dá erro: o adaptador tenta criar um banco vazio com esse nome e segue. Conferir o nome antes de subir e antes do `payload migrate` (P-1608).
- Banco novo: criar primeiro a conta do dono, pelo painel ([desenvolvimento local](desenvolvimento-local.md); na produção, P-2407).

## Schema hoje: ajuste automático

Não há migrações ainda: não existe pasta de migrações em `src/`. O adaptador do Payload ajusta o schema sozinho ao conectar (`pushDevSchema`), com três condições, conferidas no `connect` de `@payloadcms/db-postgres` 3.97.0:

- `NODE_ENV` diferente de `production`;
- `PAYLOAD_MIGRATING` diferente de `true`;
- `push` não desligado no adaptador (a loja não mexe nele).

Consequências:

- `pnpm dev`, o `test:int`, o `test:net`, o e2e e o `test:sandbox` ajustam o banco que usam.
- Além das coleções, o schema leva a tabela `rate_limits` dos limites por IP (`rateLimitTable` em `src/lib/rateLimit/table.ts`, pelo `beforeSchemaInit`): quem a cria é o ajuste automático, nunca a biblioteca (`tableCreated: true` em `src/lib/rateLimit/index.ts`).
- `pnpm build` e `pnpm start` (produção) não ajustam nada. No `test:perf`, quem ajusta o banco de teste é o seed que roda antes do build (`tests/helpers/seedHomeCli.ts`, fora de produção), os testes que abrem o Payload e a limpeza do fim da rodada; qualquer script que abre o Payload fora da produção também ajusta o banco que usa.
- Dois processos ajustando o mesmo banco ao mesmo tempo brigam. Por isso o Vitest roda um arquivo por vez e o e2e um worker só (D-0008).
- Mudança que pode perder dados (ex.: campo removido de uma coleção): o adaptador avisa e pergunta no terminal antes de aplicar; a resposta padrão é "não", que encerra o processo. Aceitar apaga a coluna com os dados.

## Migrações (etapa 16)

Decisão do dono (D-0029): as migrações nascem na etapa 16, depois das etapas que ainda mudam o banco e antes do deploy, como manda a documentação do Payload (push no dev; `migrate:create` quando o esquema estiver pronto). Criar agora obrigaria uma migração nova a cada mudança das etapas seguintes. A migração gerada do esquema sai completa, com o índice GIN da busca (conferido em 08/12/2026, antes do checkout: conferir de novo ao criar); a `pg_trgm` não entra nela, porque o adaptador a cria ao conectar, antes das migrações (`createExtensions`), e uma falha aí só vai para o log.

O que falta está nas [pendências](../02-planejamento/pendencias.md), etapa 16 (P-1601 bloqueia o lançamento). Em resumo:

1. Antes de tudo, decidir com o dono se os endereços sem uso do plugin saem do schema (P-1607). Depois, criar a 1ª migração a partir do schema inteiro.
2. Na produção, rodar `payload migrate` como passo próprio, **antes do build**, pelo endereço direto do banco (sem `-pooler`). O build lê o banco: com ele vazio, falha.
3. **Não** ligar o `prodMigrations` do adaptador: derruba o build com o banco vazio (provado em 23/12/2026).
4. Na CI, criar um banco só pelas migrações e reprovar mudança de campo sem migração.
5. Migração só acrescenta: voltar a versão da loja não volta o banco (P-2310). Apagar coluna fica para a publicação seguinte.
6. Só depois ligar o paralelo no e2e (P-2006).

## Índice da busca

O índice GIN `gin_trgm_ops` do texto de busca entra pelo `afterSchemaInit` (`searchTextIndex`), junto com o schema. Detalhes em [busca](../03-arquitetura/fluxos/busca.md).

## Backup

Backup e recuperação do banco de produção: P-1706. O banco de produção se cria vazio; o ramo "production" que já existe no Neon não serve (P-2312).
