#!/usr/bin/env bash
# Escreve o arquivo de ambiente de teste da CI. Os configs do Vitest e do Playwright o leem
# sozinhos (tests/helpers/testEnv.ts). Cada job passa no `env:` do passo SÓ os segredos de que
# precisa (nomes TESTE_*, cadastrados pelo dono em Settings > Secrets and variables > Actions); o
# que não vier fica com um valor FALSO: os testes sem internet nunca falam com serviço de fora.
# Com COPIAR_PARA_O_JOB=1 (só o job sem segredo; o knip carrega o payload.config, que para sem as
# variáveis), copia as variáveis para os passos seguintes do job.
# Nunca imprime valor nenhum: o GitHub mascara segredo no log, mas não em arquivo.
set -euo pipefail

# Segredo pedido e vazio = cadastro faltando; valor com caractere fora da lista seria lido
# diferente pelo leitor do arquivo (o `#` corta o valor). Para com o NOME, nunca o valor.
for nome in ${SEGREDOS_EXIGIDOS:-}; do
  valor=${!nome:-}
  if [ -z "$valor" ]; then
    echo "::error::Falta o segredo $nome (GitHub > Settings > Secrets and variables > Actions)."
    exit 1
  fi
  if ! [[ "$valor" =~ ^[A-Za-z0-9._@:/+=-]+$ ]]; then
    echo "::error::O segredo $nome tem espaço, quebra de linha ou caractere especial: confira o valor cadastrado."
    exit 1
  fi
done
if [ "${COPIAR_PARA_O_JOB:-}" = 1 ] && [ -n "${SEGREDOS_EXIGIDOS:-}" ]; then
  echo "::error::COPIAR_PARA_O_JOB só vale em job sem segredo."
  exit 1
fi

arquivo=.env.test
umask 077
{
  echo "DATABASE_URL=postgres://postgres:postgres@localhost:5432/sitesetetoco_test"
  echo "PAYLOAD_SECRET=ci-segredo-falso-1234567890abcdef"
  echo "NEXT_PUBLIC_SERVER_URL=http://localhost:3000"
  echo "PREVIEW_SECRET=ci-preview-falso"
  echo "MERCADOPAGO_ACCESS_TOKEN=${TESTE_MERCADOPAGO_ACCESS_TOKEN:-TEST-ci-falso}"
  # O segredo do aviso: os testes assinam o aviso com o valor daqui (o túnel é teste de mão).
  echo "MERCADOPAGO_WEBHOOK_SECRET=ci-webhook-falso"
  echo "NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY=${TESTE_MERCADOPAGO_PUBLIC_KEY:-TEST-ci-falso}"
  echo "CLOUDINARY_CLOUD_NAME=${TESTE_CLOUDINARY_CLOUD_NAME:-ci-nuvem-falsa}"
  echo "CLOUDINARY_API_KEY=${TESTE_CLOUDINARY_API_KEY:-000000000000000}"
  echo "CLOUDINARY_API_SECRET=${TESTE_CLOUDINARY_API_SECRET:-ci-segredo-falso}"
  echo "CLOUDINARY_FOLDER=test"
  echo "MELHOR_ENVIO_TOKEN=${TESTE_MELHOR_ENVIO_TOKEN:-ci-token-falso}"
  echo "MELHOR_ENVIO_ENV=sandbox"
  echo "MELHOR_ENVIO_CONTACT_EMAIL=${TESTE_MELHOR_ENVIO_CONTACT_EMAIL:-ci@exemplo.com.br}"
  # Chaves de teste públicas da Cloudflare (sempre passam): as mesmas do PC.
  echo "NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA"
  echo "TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA"
} > "$arquivo"

if [ "${COPIAR_PARA_O_JOB:-}" = 1 ]; then cat "$arquivo" >> "$GITHUB_ENV"; fi
