# Origem e licença

Adaptada de `skills/click-path-audit/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**Pedaços juntados,** do mesmo repositório, commit e licença:

- `ai-regression-testing` (erro que deixa dado velho na tela; tela que muda antes da resposta)

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- As memórias e o exemplo são os da loja, no lugar de Zustand e do botão "New Email".
- Entraram 3 tipos de defeito (7, 8 e 9) e o passo de repetir o clique com a tela em outros estados.
- Saíram a auditoria do programa inteiro e os 8 agentes. É um fluxo por vez.
- Achado sem teste que falha fica como suspeita, e nada se corrige durante.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/07-qualidade/pronto.md`).
