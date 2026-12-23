---
name: web-perimeter-owasp-2025-audit
description: Usar quando a loja estiver num endereço da internet e for hora de conferir a segurança dela por fora, depois da primeira subida, antes da compra real, ao tirar a senha de abertura ou ao trocar de hospedagem, domínio ou CDN. Não usar para revisar código nem o diff de um ramo.
---

# A loja vista por um estranho

Também dá para chamar com `/web-perimeter-owasp-2025-audit <endereço>`. Confere, com `curl` e do lado de fora, o que qualquer pessoa consegue ver. **Só olha: não conserta, não instala e não força nada.**

## Limites

- Só o endereço da loja, e no ar só com o OK do dono naquele dia. `localhost` não precisa.
- Nenhum ataque, nenhuma enxurrada de pedidos, nenhum teste de senha. Todo comando tem prazo.
- Achou um arquivo que não devia abrir: dizer só **"achei"** e o endereço. Nunca mostrar nem guardar o conteúdo.
- Nenhum programa de fora e nenhum site de análise: eles ficariam com o nosso endereço.
- A senha da loja fechada (P-2320) é do dono. Nunca aparece em comando, registro ou relatório.

**Passar aqui não prova que a loja é segura.** Dizer sempre, no fim, o que daqui não dá para ver: quem pode ler o pedido de quem (A01), pedido que o servidor faz a outro endereço (SSRF, também A01 em 2025), entrada maliciosa (A05), regra de negócio (A06), força do login (A07) e registros internos (A09). Isso é da revisão do código.

## Passo 0: o teste chega à loja?

```bash
LOJA='https://<endereço>'
curl -sS -m 10 -o /dev/null -w '%{http_code}\n' "$LOJA/"
```

- **200:** seguir.
- **401 ou 403:** a senha ou um bloqueio respondeu no lugar da loja. Tudo abaixo sai como **"não conferido"**, nunca como "protegido". O dono pode liberar o acesso deste PC na hospedagem. Sem isso, parar aqui.
- **3xx:** o endereço certo é outro. Usar o final.

## Passo 1: arquivos que não podem abrir (A02)

O comando só diz se o conteúdo parece ser o arquivo. Não mostra nada dele. Rodar em `bash`.

```bash
espiar() { # caminho, sinal do arquivo de verdade
  local corpo codigo
  corpo=$(curl -sS -m 10 -r 0-4095 -w '\n%{http_code}' "$LOJA$1" | tr -d '\0')
  codigo=${corpo##*$'\n'}
  [[ $codigo == 000 ]] && { echo "sem resposta  $1"; return; }
  if [[ $codigo == 20[06] ]] && ! grep -qiE '<!doctype|<html' <<<"$corpo" && grep -qE "$2" <<<"$corpo"
  then echo "ACHEI         $1"; else echo "$codigo nada      $1"; fi
}
espiar /.git/HEAD '^ref: refs/|^[0-9a-f]{40}$'
espiar /.git/config '^\[(core|remote )'
espiar /.npmrc '^(registry|@[a-z0-9_-]+:registry|//[^:]+:_authToken)'
espiar /docker-compose.yml '^services:'
```

"Sem resposta" é **não conferido**, nunca "protegido". 403 na pasta `/.git/` não basta: o que vale é cada arquivo.

**Arquivos de ambiente: quem confere é o dono.** No PC, uma trava recusa comando que cite o nome deles, e isso não se contorna. O dono abre no navegador o endereço da loja com o nome de cada arquivo de ambiente no fim e responde só "abriu" ou "não abriu", sem copiar nada. Abriu: é Critical, e todas as chaves de lá precisam ser trocadas no mesmo dia.

**Código original:** pegar o endereço de um `.js` da home e pedir o mesmo com `.map` no fim. O certo é 404. **Lista de pacotes** (`/package.json`, `/pnpm-lock.yaml`): só informar; o repositório é público.

## Passo 2: caminho e cabeçalhos (A02, A04)

```bash
curl -sS -m 10 -o /dev/null -w '%{http_code} %{redirect_url}\n' "${LOJA/https:/http:}/"
curl -sS -m 10 -o /dev/null -D - "$LOJA/"
curl -sS -m 10 -o /dev/null -D - "$LOJA/checkout/entrega"
curl -sS -m 10 -o /dev/null -D - -H 'Origin: https://teste.invalid' "$LOJA/api/products?limit=1"
```

- `http://` leva a `https://` com 301 ou 308. O `www` e o endereço da hospedagem levam ao endereço único (P-2321).
- Cada cabeçalho de `docs/03-arquitetura/seguranca.md`, "Cabeçalhos", chega até aqui. A CDN pode ter tirado ou trocado.
- **Outro site lendo a API:** a resposta não pode trazer `Access-Control-Allow-Origin: https://teste.invalid`. Junto com `Allow-Credentials: true`, é Critical até prova em contrário.
- **Cookies:** o de login tem `HttpOnly`, `Secure` e `SameSite=Lax`. Só aparece ao entrar: quem entra é o dono, e ele diz só se os três estão lá, nunca o valor.
- **HSTS para os subdomínios** (P-1704): só depois de conferir que todos têm HTTPS. Demora meses para desfazer.

### O que é certo nesta loja, e não é achado

| Parece erro                                            | Por que está certo                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `X-Frame-Options: SAMEORIGIN`, e não `DENY`            | A prévia do painel abre a loja numa moldura                                       |
| `unsafe-inline` nos scripts da vitrine                 | Páginas estáticas não têm nonce (D-0053). No checkout e na conta, aí sim é achado |
| `frame-src https:` no checkout                         | A página do banco abre dentro da tela, no 3DS (P-1192)                            |
| HSTS sem `includeSubDomains`                           | Espera o domínio (P-1704)                                                         |
| Painel e `/api` sem CSP                                | Decisão do `src/proxy.ts`                                                         |
| `base-uri 'none'` no checkout                          | É mais fechado que o comum                                                        |
| Scripts do Mercado Pago e do Turnstile sem `integrity` | Só informar: são arquivos deles, e podem mudar                                    |
| Redirecionamentos sem os cabeçalhos                    | O Next não os aplica ali, e não há corpo                                          |

Conferir no `docs/03-arquitetura/seguranca.md` se cada linha continua valendo.

## Passo 3: erros e avisos (A10)

```bash
curl -sS -m 10 -w '\n%{http_code}\n' "$LOJA/api/nao-existe-$RANDOM" | head -c 600
curl -sS -m 10 "$LOJA/robots.txt"
curl -sS -m 10 -o /dev/null -w '%{http_code}\n' "$LOJA/.well-known/security.txt"
```

- O erro não mostra caminho de arquivo, `node_modules`, SQL nem pilha de chamadas.
- `robots.txt` com o endereço certo, e não `localhost` (P-2305). Ele é um pedido, não uma trava. Regra para robô de IA é escolha do dono.
- `security.txt` (com `Contact` e `Expires` no futuro) é bom ter. A falta é Minor.
- Robô se reconhece pelo IP oficial, nunca pelo nome que ele diz ter (P-2307).

## Passo 4: cache enganado, só se a CDN guardar páginas

Pedir a home duas vezes e olhar o cabeçalho de cache da hospedagem. **Não guarda HTML:** escrever "não se aplica". **Guarda:** ler [references/teste-de-cache.md](references/teste-de-cache.md) antes de qualquer teste, porque feito errado ele atinge clientes de verdade.

## Resultado

```
LOJA POR FORA: <endereço>, AAAA-MM-DD, com ou sem a senha
<Critical | Important | Minor> (A0X): <o que vi> em <endereço>. Prova: <comando e resposta, sem conteúdo sensível>
CERTO: …   NÃO SE APLICA: …   NÃO CONFERIDO: … (e por quê)
DAQUI NÃO DÁ PARA VER: <a lista dos limites>
```

Achado Critical vai ao dono na hora. Os outros viram pendência com o OK dele, dizendo o que corrigir e sem ensinar a provocar (D-0078). O conserto é outro trabalho, pelo `docs/03-arquitetura/seguranca.md`.

**Reconferir na etapa 23:** o cabeçalho de cache da hospedagem, a tabela do que é certo e os caminhos do Passo 1. **Na 25:** rodar tudo de novo, já sem a senha.
