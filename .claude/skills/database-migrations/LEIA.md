# Origem e licença

Adaptada de `skills/database-migrations/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- Tudo passou para o Payload e o Neon. São as 9 regras escolhidas para a loja.
- Entraram os 4 comandos proibidos, o ponto de volta, a tabela de versões (`_v`) e a pergunta "novo ou renomeado".
- O passo de ler o SQL chama o agent `database-reviewer`, que só confere.
- Saíram Prisma, Drizzle direto, Kysely, Django, Go, o índice concorrente e o laço que podia não terminar.
- O exemplo em SQL é o `postgres-column-rename.sql` da origem, traduzido e encurtado. O outro exemplo saiu.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/08-operacao/banco-e-migracoes.md`).
