# Origem e licença

Adaptada de `skills/agent-eval/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**Pedaços juntados,** do mesmo repositório, commit e licença:

- `agent-harness-construction` (lista para ajustar o agent antes da prova)

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- Mede "achou o defeito?" e "alarmes falsos", com defeitos que a loja já corrigiu.
- Usa cópia sem histórico, no lugar de worktree, para o agent não achar a resposta.
- Saíram o programa `agent-eval`, os arquivos YAML e a comparação com outras marcas.
- A descrição diz quando usar e quando não usar.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/09-engenharia/claude-code.md`).
