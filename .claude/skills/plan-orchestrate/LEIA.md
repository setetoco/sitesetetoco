# Origem e licença

Adaptada de `skills/plan-orchestrate/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**Pedaços juntados,** do mesmo repositório, commit e licença:

- `change-impact` (quem usa, dado que já existe, o que não tem volta)
- `product-capability` (situações, falha no meio, perguntas que travam)
- `search-first` (procurar pronto antes de criar)
- `blueprint` (cada passo diz como provar e como voltar)
- `module-regression` (base verde antes; não provado é não conferido)
- `hexagonal-architecture` (dividir arquivo grande em fatias)
- `dynamic-workflow-mode` (o que já deu errado)
- `agents/planner.md` (risco de cada passo; dividir reforma grande)

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- Virou conferência de um plano pronto. A original transformava o plano em comandos do ECC, que a loja não tem.
- Saíram os comandos `orch-*`, a tabela de palavras em inglês e a execução em lote.
- A descrição diz quando usar e quando não usar.
- Em "Dividir arquivo grande", mover e simplificar são fatias separadas (ideia do roteiro `refactoring` do PStack, `cursor/plugins`, © 2026 Lauren Tan, MIT, commit `200f8312`).
- Cada passo diz quem confere, pelos agents do `AGENTS.md`, e o `revisor` lê o plano antes do dono.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/07-qualidade/pronto.md`).
