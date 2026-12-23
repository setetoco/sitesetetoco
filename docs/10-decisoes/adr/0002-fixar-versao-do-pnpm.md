# 0002 — Fixar a versão do pnpm no projeto

> Status: aceita. · Data: 2026-12-08. · Decisão no registro: D-0027. A versão fixa subiu depois para a 12.29.0 (D-0062), e a regra dos 7 dias saiu em 23/12/2026 (D-0079).

## Contexto

A regra dos 7 dias (`minimumReleaseAge` em `pnpm-workspace.yaml`) só existe no pnpm 10.16 ou mais novo, mas o `package.json` não dizia qual pnpm usar: não tinha `packageManager`. Com um pnpm mais velho, a regra seria ignorada sem aviso.

Junto, havia configuração sem efeito ou que atrapalhava (P-2028):

- `.npmrc` com `legacy-peer-deps=true`, opção do npm que o pnpm não conhece (nenhuma ocorrência no código do pnpm 10.32.1), e `enable-pre-post-scripts=true`, que já é o padrão.
- `pnpm.onlyBuiltDependencies: ["sharp"]` no `package.json` não só repetia o `allowBuilds` do `pnpm-workspace.yaml`: ele o anulava. Numa instalação limpa com o pnpm 10.32.1, o pnpm avisou "Ignored build scripts: esbuild"; sem essa linha, o esbuild compilou. Conferido em 08/12/2026.

Na data, o npm marcava o pnpm 12.26.0 como `latest`. A 12 é estável desde 26/08/2026, foi reescrita em Rust e mantém os comandos, as configurações e o formato do lockfile da 11. A 10 está duas versões atrás. Desde a 11, o pnpm não lê mais o campo `pnpm` do `package.json` e, do `.npmrc`, lê só registro e login. A Vercel lista a 12 entre as versões suportadas.

## Opções consideradas

1. **Deixar como está.** Contras: quem tiver um pnpm antigo instala sem a regra dos 7 dias; o `allowBuilds` continua anulado.
2. **Fixar a última 10 (10.34.9).** Prós: nenhuma mudança de versão principal. Contras: fica duas versões atrás e a subida para a 11 ou a 12 continua por fazer.
3. **Fixar a 11 (11.29.0).** Prós: configuração nova, código maduro. Contras: a 12 já é a `latest`, e a subida 11 → 12 seria outro passo.
4. **Fixar a 12 (12.25.1, a mais nova com 7+ dias).** Prós: versão atual, mesma configuração da 11. Contras: código reescrito há pouco tempo, então mais chance de erro novo.

## Decisão

Opção 4, aprovada pelo dono em 08/12/2026: `"packageManager": "pnpm@12.25.1"` no `package.json`. Um pnpm mais velho, ao ver o campo, baixa e roda a versão fixada (testado com o 10.32.1). Toda configuração do pnpm foi para o `pnpm-workspace.yaml` (`allowBuilds`, `minimumReleaseAge`, `overrides`, `patchedDependencies`). O `.npmrc` foi apagado e o `onlyBuiltDependencies`, tirado. Se a 12 quebrar algo, a volta é para a 11.29.0, sem mudar mais nada.

Conferido depois da troca: a instalação com `--frozen-lockfile` passa na política de idade, o patch do e-commerce é aplicado e o `test:int` passa (5461 testes). O lockfile ganhou só um documento no topo com a versão e a integridade do próprio pnpm.

## Consequências

- Mais fácil: todos (e a CI) usam o mesmo pnpm; a regra dos 7 dias está garantida (até 23/12/2026, D-0079); os scripts de instalação permitidos rodam de fato.
- Mais difícil: atualizar o pnpm vira um commit, e a versão nova também precisa ter 7+ dias (até 23/12/2026, D-0079).
- Fontes (lidas em 08/12/2026): pnpm.io, "pnpm 12.0" e "Migrating from v10"; vercel.com/docs/package-managers; `pnpm view pnpm dist-tags` e `time`.
