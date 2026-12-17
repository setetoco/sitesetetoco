#!/usr/bin/env bash
# Confere os grupos do test:e2e da CI (.github/ci/e2e-grupos.txt): todo arquivo de teste de
# tests/e2e/ (o padrão do Playwright, em qualquer subpasta: *.spec.* e *.test.* de .js/.ts,
# .cjs/.mjs/.cts/.mts e .jsx/.tsx) está em exatamente um grupo, e todo arquivo dos grupos existe.
# Os nomes nos grupos são relativos a tests/e2e/.
# Com o argumento N, imprime só os caminhos do grupo N (o job do e2e usa).
set -euo pipefail

grupos=.github/ci/e2e-grupos.txt
linhas=$(grep -v '^\s*#' "$grupos" | grep -v '^\s*$')

if [ $# -eq 1 ]; then
  linha=$(sed -n "${1}p" <<<"$linhas")
  [ -n "$linha" ] || { echo "::error::Grupo $1 não existe em $grupos." >&2; exit 1; }
  for arquivo in $linha; do printf 'tests/e2e/%s\n' "$arquivo"; done
  exit 0
fi

listados=$(tr -s ' ' '\n' <<<"$linhas" | grep -v '^$' | sort)
existentes=$(cd tests/e2e && find . -type f | sed 's|^\./||' |
  grep -E '\.(spec|test)\.[cm]?[jt]sx?$' | sort)
erro=0
repetidos=$(uniq -d <<<"$listados")
if [ -n "$repetidos" ]; then echo "::error::Em mais de um grupo do e2e: $repetidos"; erro=1; fi
fora=$(comm -13 <(uniq <<<"$listados") <(echo "$existentes"))
if [ -n "$fora" ]; then echo "::error::Fora dos grupos do e2e ($grupos): $fora"; erro=1; fi
sobrando=$(comm -23 <(uniq <<<"$listados") <(echo "$existentes"))
if [ -n "$sobrando" ]; then echo "::error::Nos grupos do e2e, mas não existe: $sobrando"; erro=1; fi
quantos=$(wc -l <<<"$linhas")
if [ "$quantos" -ne "${GRUPOS_E2E:-$quantos}" ]; then
  echo "::error::$grupos tem $quantos grupos; a matriz do e2e no ci.yml, $GRUPOS_E2E."; erro=1
fi
[ "$erro" -eq 0 ] && echo "Grupos do e2e: $(wc -l <<<"$listados") arquivos em $quantos grupos, nenhum fora."
exit "$erro"
