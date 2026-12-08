# 0002 — Fixar a versão do pnpm no projeto

> Status: proposta. · Data: 2026-12-08. · Decisão no registro: nenhuma ainda (espera o dono).

## Contexto

A regra dos 7 dias (`minimumReleaseAge` em `pnpm-workspace.yaml`) só existe no pnpm 10.16 ou mais novo, e `allowBuilds` também é do pnpm 10. Mas o `package.json` não diz qual pnpm usar: não tem `packageManager` nem `engines.pnpm`. Com um pnpm mais velho, a regra dos 7 dias é ignorada sem aviso. A máquina na nuvem usada na revisão dos docs tinha o pnpm 10.28.0.

Junto, há configuração sem efeito ou duplicada (P-2028): `.npmrc` com `legacy-peer-deps=true`, opção do npm que o pnpm 10.28 não conhece, e `enable-pre-post-scripts=true`, que já é o padrão; `pnpm.onlyBuiltDependencies` no `package.json` repete o `allowBuilds`, que a documentação do pnpm 10 diz substituir essa opção.

## Opções consideradas

1. **Deixar como está.** Contras: quem tiver um pnpm antigo instala sem a regra dos 7 dias.
2. **`packageManager: "pnpm@<versão>"` no `package.json`.** Com `managePackageManagerVersions` (padrão `true` no pnpm 10), o pnpm baixa e roda a versão escrita ali. É o mesmo campo do Corepack e o que as ações de CI do pnpm leem. Contras: atualizar o pnpm vira um commit.
3. **Só `engines.pnpm: ">=10.16.0"`.** No desenvolvimento, o pnpm para com erro se a versão não bate. Contras: não deixa todos na mesma versão.

## Decisão

Proposta: opções 2 e 3 juntas. `packageManager` com a versão exata (a mais nova do pnpm 10 com 7+ dias) e `engines.pnpm` com o mínimo da regra. No mesmo commit: apagar o `.npmrc` (as duas linhas não fazem nada) e tirar `pnpm.onlyBuiltDependencies` (fica o `allowBuilds`), conferindo com uma instalação limpa que o `sharp` e os demais continuam compilando.

## Consequências

- Mais fácil: todo mundo (e a CI) com o mesmo pnpm; a regra dos 7 dias garantida.
- Vigiar: a versão do pnpm também precisa ter 7+ dias.
- Fontes: pnpm 10, configurações `managePackageManagerVersions`, `packageManagerStrictVersion`, `allowBuilds`, `minimumReleaseAge` (pnpm.io/10.x/settings, lido em 08/12/2026); busca de `legacy-peer-deps` no código do pnpm 10.28.0 instalado (nenhuma ocorrência).
- Quando: na camada de configuração.
