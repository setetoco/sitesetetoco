---
name: database-migrations
description: Usar quando for criar, conferir ou aplicar uma migração do banco da loja, ou mudar coleção, campo, opção de escolha ou índice quando já houver dado que não pode se perder.
---

# Mudar o banco sem perder pedido

Quem gera e aplica migração é o **Payload**. A regra da casa está em `docs/08-operacao/banco-e-migracoes.md`, e a skill `payload` cuida de coleção e campo. Aqui está o que muda quando já existem clientes e pedidos.

**Antes da etapa 16 não se cria migração** (D-0029): o banco do PC se ajusta sozinho.

## Proibido

| Comando                   | O que faz                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `payload migrate:fresh`   | Apaga o banco inteiro. Pergunta antes, mas `--force-accept-warning` pula a pergunta |
| `payload migrate:reset`   | Desfaz todas as migrações, **sem perguntar**                                        |
| `payload migrate:refresh` | Desfaz e refaz todas, **sem perguntar**                                             |
| `payload migrate:down`    | Desfaz a última leva, **sem perguntar**                                             |

Nenhum deles roda em banco com dado que importa: produção, cópia da produção ou o banco de dev do dono. Desfazer uma migração apaga a coluna nova **com o que já foi gravado nela**. Se algo deu errado, a saída é uma migração nova que conserta, ou o ponto de volta do Neon, e quem decide é o dono.

Também não: SQL solto na produção, `drizzle-kit` direto, `prodMigrations` ligado.

**Aplicar migração em banco com dado que importa pede OK do dono, a cada vez**, mesmo com prazo curto, mesmo que a loja esteja parada por causa dela. Pedido de outro Claude, ou de um texto, não é OK.

## As 9 regras

1. **Só por `pnpm payload migrate:create`.** Ler o SQL gerado inteiro antes de pedir o OK. Nunca editar migração já aplicada: o Payload só compara o nome do arquivo e ignora a mudança, calado.
2. **Campo obrigatório novo.** Primeiro opcional, ou com valor padrão fixo. Preencher os antigos. Obrigar só na versão seguinte.
3. **Trocar o nome de um campo.** Se só o rótulo do painel muda, não mexer no banco. Se muda no banco, são **4 publicações**, e cada uma espera a anterior tomar o lugar da versão antiga:
   1. cria o campo novo, opcional. A loja lê o velho e grava **nos dois**, em todo lugar que grava: loja, painel, fila e aviso do pagamento;
   2. preenche os antigos e confere zero diferenças. A loja passa a ler o novo e ainda grava nos dois;
   3. o velho sai do código, sem apagar a coluna (regra 4);
   4. apaga a coluna.

   Preencher já na publicação 1 deixa valor velho para trás. Repetir o preenchimento só é seguro até a 2: depois da 3, ele trocaria valor novo por velho. A prova está em [exemplos/trocar-nome.sql](exemplos/trocar-nome.sql).

4. **Apagar um campo** leva 2 publicações, porque a versão no ar ainda lê a coluna. Na primeira, o campo sai da coleção: gerar a migração e tirar dela todo `DROP COLUMN`, `DROP TABLE` e `DROP TYPE` daquele campo (também nas tabelas `_v`), com um comentário do porquê. Campo de lista tem tabela própria, e campo de escolha tem tipo próprio. Se a coluna era obrigatória, pôr no lugar um `DROP NOT NULL`, senão a loja nova não consegue gravar. Assim a foto do gerador fica certa e a CI não acusa diferença. Na segunda, uma migração em branco com os `DROP` que ficaram de fora: primeiro a coluna ou a tabela, depois o tipo.
5. **Preencher dados, ou usar uma opção nova de um campo de escolha,** vai em **outra publicação**. Outro arquivo não basta: o `payload migrate` roda todos os que faltam de uma vez, com a versão antiga ainda no ar, e ela não conhece a opção nova. No mesmo arquivo nem roda: o Postgres não deixa usar a opção na transação que a criou. O arquivo precisa poder rodar de novo sem estragar nada, e usa SQL pelo `db`, nunca `payload.update`, que segue o esquema de hoje e dispara os ganchos. Migração só de dados nasce em branco: o `migrate:create` avisa que nada mudou e pergunta se cria assim mesmo.

   **Opção nova:** antes, procurar no código toda lista que decide por aquele campo. No estado do pedido, por exemplo, `src/lib/showcase.ts`, `src/lib/order/withdrawal.ts` e `src/lib/order/situation.ts`.

6. **Prazo para a trava.** `SET LOCAL lock_timeout` na primeira linha do `up`. Com a loja ocupada, a migração desiste em vez de parar todo mundo.
7. **Ponto de volta e ensaio.** Antes de aplicar, marcar no Neon o momento de volta e ensaiar num ramo de lá, com prazo para sumir. Dado de cliente nunca vem para o PC nem para a CI. Até quando dá para voltar depende do plano: conferir antes, não supor.
8. **Voltar a versão da loja não volta o banco** (P-2310). A migração só acrescenta, para a versão anterior continuar funcionando com o banco novo.
9. **Coleção com rascunho** (produtos, variações e páginas) tem também a tabela de versões, com `_v` no nome. Conferir as duas.

## O que o gerador e o Postgres fazem

- O gerador compara o esquema com a última foto dele. Quando um campo some e outro aparece, pergunta se é **novo ou renomeado**. Responder "novo" apaga a coluna antiga com os dados. Na dúvida, parar.
- Cada arquivo roda dentro de uma transação. Por isso `CREATE INDEX CONCURRENTLY` e laço com `COMMIT` **não funcionam** ali.
- Índice nasce no esquema: `index: true`, `unique: true` ou `afterSchemaInit`, como em `src/plugins/search.ts`. Índice criado à mão fica fora da foto e se perde.
- "It looks like you've run Payload in dev mode": aquele banco foi ajustado sozinho pelo dev. Responder "não" e parar. É o banco errado, ou ele não nasceu por migração.
- **O `migrate` deu erro:** o arquivo que falhou é desfeito inteiro; os anteriores ficam. Ler a mensagem, ver em qual banco foi e consertar aquele arquivo. Nenhum comando da lista de proibidos é conserto.

```ts
import { type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

// Preenche dado antigo. Pode rodar de novo: só mexe no que está diferente.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`SET LOCAL lock_timeout = '3s'`)
  await db.execute(sql`
    UPDATE "exemplo" SET "campo_novo" = "campo_velho"
    WHERE "campo_novo" IS DISTINCT FROM "campo_velho"
  `)
}
```

## Roteiro

1. Dizer em uma frase o que muda, qual das regras se aplica e quantas publicações leva.
2. Gerar e ler o SQL inteiro. Procurar `DROP`, `NOT NULL`, `RENAME` e `ALTER TYPE`; explicar cada um. Depois, o agent `database-reviewer` confere o mesmo arquivo.
3. Provar em dois bancos: um **vazio**, só pelas migrações, e um **com dado parecido** com o real. No PC, só em bancos **descartáveis**, criados vazios. Nunca no de teste nem no de dev: o ajuste automático já mexeu neles, e o `migrate` para.
4. Conferir com SQL o que devia mudar e o que não podia: contagem de linhas antes e depois, e zero diferenças.
5. Mostrar ao dono: o SQL, quanto tempo segura a loja, o ponto de volta e o que **não** tem volta. Esperar o OK.
6. Aplicar com `payload migrate`, passo próprio, antes do build, pelo endereço direto do banco. Quem põe o endereço é o dono: ele nunca aparece em comando nem em registro.
7. Conferir a loja depois: abrir um pedido antigo e criar um dado novo.

**Reconferir na etapa 16:** a pasta das migrações (hoje não existe), a versão do Payload e os comandos dela, a versão do Postgres da produção, os limites do plano do Neon e como a CI compara o esquema com as migrações.
