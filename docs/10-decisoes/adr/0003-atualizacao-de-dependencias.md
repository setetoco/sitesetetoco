# 0003 — Robô de atualização de dependências

> Status: proposta. · Data: 2026-12-08. · Decisão no registro: nenhuma ainda (espera o dono).

## Contexto

Hoje as dependências são atualizadas à mão, quando alguém lembra. Correção de segurança pode passar semanas sem entrar. A loja exige 7 dias de idade para toda versão (`minimumReleaseAge: 10080`), inclusive as dependências das dependências. O robô só faz sentido com a CI de pé, para cada atualização passar pelos testes. Na data não havia CI; desde 21/12/2026 ela roda a bateria inteira e é exigida pela `main` (P-2001), mas não dispara em `pull_request` nem em ramo `dependabot/**` e exige segredos que o robô não recebe: ligar o robô pede esse ajuste ([testes](../../07-qualidade/testes.md), "CI").

## Opções consideradas

1. **Manual.** Contras: depende de lembrar; segurança atrasa.
2. **Dependabot (GitHub).** Já vem com o GitHub. Desde julho de 2026 espera 3 dias depois da publicação antes de abrir o PR de versão, e o prazo é configurável pela opção `cooldown` do `dependabot.yml` (pode ir a 7 dias). Atualização de segurança não espera. Contras: a espera vale só para o pacote atualizado; a instalação dele pode puxar dependência transitiva nova demais, e então o `pnpm install --frozen-lockfile` da CI falha com `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` (relatado com o pnpm 11 em julho de 2026; a conversão automática da regra do pnpm em `cooldown` estava em aberto no Dependabot).
3. **Renovate.** Tem `minimumReleaseAge` próprio (pode ser 7 dias) e agrupa PRs com mais controle. Contras: é um app a instalar; por padrão não lê a regra do pnpm (só com a opção experimental `minimumReleaseAgePackageManagerSync`, que passa e lê a idade do pnpm 10.16+); na manutenção do lockfile, a checagem de idade fica pendente, a não ser com essa opção e o pnpm 10.17+; sozinho, não confere as transitivas.

## Decisão

Proposta: opção 2, Dependabot, com `cooldown` de 7 dias para bater com a regra do pnpm e atualizações de segurança ligadas. Motivo: já vem com o GitHub, sem app novo, e cobre o essencial. Ligar só depois do ajuste da CI (acima). Se o problema das transitivas aparecer, resolver com exceção pontual (`minimumReleaseAgeExclude` com versão exata, motivo e validade) ou esperar a versão ter 7 dias; nunca baixar a regra.

## Consequências

- Mais fácil: atualização chega sozinha, com teste.
- Vigiar: PR de segurança chega antes dos 7 dias e pode bater na regra do pnpm; o dono decide caso a caso.
- Fontes (lidas em 08/12/2026): GitHub Blog, "The case for a cooldown: Why Dependabot now waits before issuing version updates" (23/07/2026); docs do Renovate, "Minimum Release Age"; discussão 38115 do Renovate; dev.classmethod.jp, "pnpm v11 minimumReleaseAge Causes Dependabot CI Failures" (11/07/2026).
- Quando: espera o OK do dono.
