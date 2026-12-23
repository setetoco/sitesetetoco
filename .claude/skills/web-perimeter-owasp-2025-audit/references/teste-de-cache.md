# Teste do cache enganado

Só quando a CDN guarda páginas HTML. O risco: um estranho pede a página com um cabeçalho falso, a CDN guarda a resposta estragada e a entrega às clientes.

**O cuidado:** o teste usa um endereço com um número sorteado (`?__cb=…`), para cair numa cópia que nenhuma cliente vê. Antes, ele prova que a CDN separa as cópias por esse número. Se não provar, para sozinho. Rodar só com o OK do dono, e de preferência com a loja ainda fechada.

O teste reconhece `CF-Cache-Status`, `X-Cache` e `Age`. A hospedagem usa outro nome? Trocar nas duas expressões do começo. Sem isso ele para sem conferir nada.

## O teste

Salvar no scratchpad e rodar com `bash teste-de-cache.sh https://<endereço>/`.

```bash
#!/usr/bin/env bash
set -euo pipefail
ALVO="${1:?diga o endereço, com a barra no fim}"
GUARDOU='^(cf-cache-status:[[:space:]]*HIT|x-cache:[[:space:]]*Hit|age:[[:space:]]*[1-9])'
NOVO='^(cf-cache-status:[[:space:]]*MISS|x-cache:[[:space:]]*Miss)'

sorteia() { openssl rand -hex 8; }
A=$(sorteia); B=$(sorteia); C=$(sorteia)
for n in "$A" "$B" "$C"; do [[ $n =~ ^[0-9a-f]{16}$ ]] || { echo 'PAROU: número inválido'; exit 1; }; done
[[ $A != "$B" && $A != "$C" && $B != "$C" ]] || { echo 'PAROU: número repetido'; exit 1; }

PASTA=$(mktemp -d); trap 'command rm -rf "$PASTA"' EXIT
pede() { # número, nome do arquivo, cabeçalhos extras
  local n=$1 arq=$2; shift 2
  curl -sS --connect-timeout 3 --max-time 5 -D "$PASTA/$arq.h" -o "$PASTA/$arq.b" "$@" "${ALVO}?__cb=$n"
}

# 1. A CDN separa as cópias pelo número? No máximo 3 pedidos com o mesmo.
guardou=0
for _ in 1 2 3; do
  pede "$A" a
  if grep -Eiq "$GUARDOU" "$PASTA/a.h"; then guardou=1; break; fi
done
pede "$B" b
if [[ $guardou -ne 1 ]] || ! grep -Eiq "$NOVO" "$PASTA/b.h" || grep -Eiq "$GUARDOU" "$PASTA/b.h"; then
  echo 'PAROU: não provei que as cópias são separadas. Nada foi testado.'; exit 1
fi

# 2. O cabeçalho falso, numa cópia só nossa. 3. O mesmo endereço, limpo.
pede "$C" falso -H 'X-Forwarded-Host: teste-de-cache.invalid' -H 'X-Forwarded-Scheme: nothttps'
pede "$C" limpo

reflete() { grep -qi 'teste-de-cache.invalid' "$PASTA/$1.h" "$PASTA/$1.b"; }
codigo() { awk 'NR==1{print $2}' "$PASTA/$1.h"; }
if grep -Eiq "$GUARDOU" "$PASTA/limpo.h" && { reflete limpo || [[ $(codigo limpo) == [45]* ]]; }; then
  echo 'ACHEI: a CDN guardou e devolveu a resposta estragada.'
elif reflete falso; then
  echo 'ATENÇÃO: a loja repete o cabeçalho falso, mas a CDN não guardou.'
else
  echo 'CERTO: o cabeçalho falso não mudou a resposta.'
fi
```

`ACHEI` é Critical e vai ao dono na hora. `ATENÇÃO` é Important. `PAROU` é "não conferido".

## Provar o teste antes de usar

Este servidor de mentira roda só neste PC. Em `/ruim`, a cópia ignora o cabeçalho falso; em `/bom`, não.

```bash
cat > falsa.py <<'PY'
import http.server
COPIAS = {}
class Falsa(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        caminho, _, busca = self.path.partition('?')
        host = self.headers.get('X-Forwarded-Host', 'loja.example')
        chave = (caminho, busca) if caminho.startswith('/ruim') else (caminho, busca, host)
        estado = 'HIT' if chave in COPIAS else 'MISS'
        corpo = COPIAS.setdefault(chave, f"<link href='https://{host}/app.css'>".encode())
        self.send_response(200)
        self.send_header('CF-Cache-Status', estado)
        self.end_headers()
        self.wfile.write(corpo)
http.server.HTTPServer(('127.0.0.1', 8765), Falsa).serve_forever()
PY
python3 falsa.py & servidor=$!
sleep 1
bash teste-de-cache.sh http://127.0.0.1:8765/ruim   # ACHEI
bash teste-de-cache.sh http://127.0.0.1:8765/bom    # ATENÇÃO
kill "$servidor"
```
