# Origem e licença

Adaptada de `skills/web-perimeter-owasp-2025-audit/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- Saíram o conserto (quebraria a prévia do painel e o `src/proxy.ts`) e a ferramenta de fora por `npx`.
- Entrou o passo 0: provar que o teste chega à loja.
- Entrou a tabela do que é certo na loja, para não dar alarme falso.
- Os arquivos de ambiente são conferidos pelo dono, no navegador.
- SSRF passou para a A01, como na lista de 2025. O teste de cache foi para `references/` e só roda se a CDN guardar páginas.
- A descrição diz quando usar e quando não usar.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/03-arquitetura/seguranca.md`).
