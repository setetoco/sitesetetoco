# Visão geral da arquitetura

> Objetivo: mostrar as peças do sistema e como elas se ligam. · Ler antes de: qualquer mudança que atravesse mais de uma pasta de `src/`. · Fonte de verdade de: o desenho do sistema; os detalhes ficam nos docs ligados abaixo.
> Conferido contra o código em: 2026-12-26, commit 11ec8230.

## Em uma frase

Um único app Next.js serve a loja e o painel do Payload no mesmo processo, sobre um banco Postgres. Os serviços de fora são o Mercado Pago, o Melhor Envio, o ViaCEP, o Cloudinary, o Turnstile da Cloudflare e o Resend (e-mail).

## Desenho

```mermaid
flowchart LR
  cliente[Navegador do cliente]
  dono[Navegador do dono]
  subgraph app[App Next.js]
    loja["Loja<br/>src/app/(app)"]
    rotas["Rotas próprias<br/>/carrinho, /checkout, /busca, /conta"]
    payload["Payload: painel e API<br/>src/app/(payload)"]
    regras["Regras<br/>src/lib, src/payments"]
  end
  db[(Postgres)]
  mp[Mercado Pago<br/>API de Orders]
  me[Melhor Envio]
  vc[ViaCEP]
  cld[Cloudinary]
  ts[Turnstile]
  rs[Resend]
  cron[Agendador da hospedagem]

  cliente --> loja
  cliente --> rotas
  cliente -->|carrinho e pagamento| payload
  cliente -->|SDK do cartão| mp
  cliente -->|fotos pelo CDN| cld
  dono --> payload
  loja --> regras
  rotas --> regras
  payload --> regras
  regras --> db
  regras -->|criar, ler, cancelar, buscar| mp
  regras -->|cotar frete| me
  regras -->|confirmar CEP| vc
  regras -->|conferir anti-robô| ts
  regras -->|e-mail da conta e avisos| rs
  payload -->|enviar foto| cld
  mp -->|webhook assinado| payload
  cron -->|rodar a fila| payload
```

## As peças

| Peça | Onde | O que faz |
| --- | --- | --- |
| Loja | `src/app/(app)/` | Páginas do cliente: home, catálogo, produto, busca, carrinho, checkout, conta e Meus pedidos |
| Rotas próprias | `route.ts` dentro de `src/app/(app)/` | JSON que a loja usa fora da API do Payload: frete, estoque, sugestões, estado da compra, Pix aberto, pagamento anterior, a tentativa do "Conferir", as de `/next` (seed e pré-visualização) e as da conta (`/conta/…`: cadastro, código, reenviar o código, troca de e-mail, sair, carrinho do login, desistência). Ver [rotas e API](../05-backend/rotas-e-api.md) |
| Painel e API do Payload | `src/app/(payload)/` | Painel do dono em `/admin` e API REST em `/api` (carrinho, pagamento, conta, webhook) |
| Modelo de dados | `src/collections/`, `src/globals/`, `src/fields/`, `src/plugins/index.ts` | Coleções, globais e campos. Ver [modelo de dados](modelo-de-dados.md) |
| Regras de acesso | `src/access/` e as regras do plugin de e-commerce | Quem lê e escreve o quê. Ver [controle de acesso](controle-de-acesso.md) |
| Pagamento | `src/payments/mercadopago/`, `src/lib/checkout/`, `src/lib/payment.ts` | Cobrança e liquidação. Ver [pedido e pagamento](fluxos/pedido-e-pagamento.md) |
| Fila do pagamento | `src/payments/jobs/` | Trabalho que continua depois da resposta, nos Jobs do Payload: cancelar os outros Pix, avisar o dono, confirmar a desistência, conferir os pagamentos (a cada 10 min) e limpar os contadores (a cada hora). Roda a cada minuto pelo `autoRun` (só depois do 1º pedido à `/api` ou ao painel; desligado nos testes) e pela rota `/api/payload-jobs/run?queue=pagamentos` (sem o `queue`, ela roda só a fila `default`), que o agendador da hospedagem chama com o `CRON_SECRET`. As tarefas curtas saem logo depois da resposta, pelo `kickPaymentQueue`. Ver [fila e avisos](fluxos/fila-e-avisos.md) |
| Regras da loja | `src/lib/` | Conta, carrinho, catálogo, produto, frete, estoque, pedido, busca, limites, cache |
| Antes de cada página e na subida | `src/proxy.ts`, `src/instrumentation.ts` | O proxy põe a CSP e trava a saída aberta por outro site ([segurança](seguranca.md)); o `register` confere a loja no ar (abaixo) |
| Componentes | `src/components/` | Telas e peças de UI |
| Banco | Postgres com a extensão `pg_trgm` | Dados do Payload, o índice de busca, a fila e os contadores dos limites (`rate_limits`) |

## Serviços de fora

| Serviço | Para quê | Quem chama | Doc |
| --- | --- | --- | --- |
| Mercado Pago | Cobrar no Pix e no cartão; avisar o pagamento por webhook | Servidor (`src/payments/mercadopago/client.ts`) e o SDK do cartão no navegador | [Mercado Pago](../06-integracoes/mercado-pago.md) |
| Melhor Envio | Preço e prazo do frete | Servidor (`src/lib/shipping/melhorEnvio.ts`) | [Melhor Envio e ViaCEP](../06-integracoes/melhor-envio-e-viacep.md) |
| ViaCEP | Cidade, UF, rua e bairro do CEP | Servidor (`src/lib/shipping/viaCep.ts`) | [Melhor Envio e ViaCEP](../06-integracoes/melhor-envio-e-viacep.md) |
| Cloudinary | Guardar e servir as fotos | Painel (plugin de armazenamento) e o navegador pelo CDN | [Cloudinary](../06-integracoes/cloudinary.md) |
| Turnstile | Barrar robô no pagamento e nos 4 formulários abertos a quem não entrou na conta (cadastro, reenviar o código, "esqueci a senha" e contato) | Widget no navegador; conferência no servidor (`src/lib/turnstile.ts`) | [Turnstile](../06-integracoes/turnstile.md) |
| Resend | Mandar os e-mails da conta, a confirmação da desistência, os avisos ao dono e os que o dono configurar no formulário de contato | Servidor (`emailAdapter` em `src/lib/email.ts`) | [Resend](../06-integracoes/resend.md) |

Os e-mails do pedido (confirmação, Pix pendente) são da etapa 12.

## Conferências na subida

O app para na subida, com o nome da variável e nunca o valor, quando falta configuração. As chamadas ficam em `src/plugins/index.ts`, menos a do e-mail e as das coleções do próprio Payload (travas de edição, preferências e agenda da fila), em `src/payload.config.ts`, e a da loja no ar (`src/instrumentation.ts`).

| Conferência | Onde | Em produção | Fora dela |
| --- | --- | --- | --- |
| Cloudinary: as 4 variáveis e a pasta `dev`, `test` ou `prod` | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` | Para | Para |
| Melhor Envio: token, ambiente e e-mail de contato | `melhorEnvioEnv` em `src/lib/shipping/env.ts` | Para | Para |
| Turnstile: as duas chaves | `checkTurnstileAtStartup` em `src/lib/turnstile.ts` | Para sem chave; com chave de teste, avisa (e a trava da loja no ar recusa) | Usa a chave de teste |
| Chave pública do Mercado Pago | `mercadoPagoPublicKey` em `src/lib/mercadoPagoPublicKey.ts` | Para | Fica vazia; o Pix segue |
| Cabeçalho com o IP do cliente (`TRUSTED_IP_HEADER`) | `checkTrustedIpHeaderAtStartup` em `src/lib/rateLimit/clientIp.ts` | Para (o `next build` fica de fora) | Usa o último item do `x-forwarded-for` |
| E-mail: a chave do Resend e o remetente | `emailAdapter` em `src/lib/email.ts` | Para | Sem a chave, nunca envia |
| O que a loja envelopa do plugin e do Payload | A lista está em [Payload](../05-backend/payload.md#ao-atualizar-o-payload) | Para se o plugin mudar o que a loja envelopa | Igual |
| Loja no ar: todas as variáveis juntas | `stopUnlessReady` em `src/lib/startup/readyToServe.ts` | Encerra o processo, com a lista do que falta | Não roda |

A trava da loja no ar vale em produção, fora do `next build`; só o teste local de produção (`LOCAL_PRODUCTION_TEST=1` e endereço em `http://localhost`, juntos) a dispensa. Ela exige:

- todas as variáveis, também o token e a chave do webhook do Mercado Pago e o `CRON_SECRET`;
- endereço público em `https://`;
- credencial e chave que não sejam de teste, Melhor Envio em `production` e pasta `prod` no Cloudinary;
- remetente num domínio próprio, e um cabeçalho de IP que o cliente não escreve;
- os 3 segredos gerados pela loja com 32 caracteres ou mais, e todos diferentes entre si e da chave do webhook;
- os valores públicos do build iguais aos da subida;
- a fila do pagamento ligada (sem `PAYMENT_QUEUE_AUTORUN_OFF=1`).

Fora da loja no ar, sem a chave do webhook, o webhook responde 503; sem o token, o pagamento responde HTTP 200 com `status: 503` e `pagamento_indisponivel` no corpo, como todo erro do `initiate`. A conta do Mercado Pago é conferida no 1º pagamento ([segurança](seguranca.md)). A lista completa das variáveis está em [variáveis de ambiente](../08-operacao/ambiente.md).

## Ambientes

| Ambiente | Banco | Pasta do Cloudinary | Mercado Pago |
| --- | --- | --- | --- |
| Desenvolvimento | Postgres local `sitesetetoco_dev` | `dev` | Conta de teste |
| Testes | Postgres local `sitesetetoco_test` (arquivo de ambiente de teste) | `test` | Conta de teste (só o `test:net` e o `test:sandbox` falam com ela; o e2e usa o SDK falso e respostas simuladas, ver [testes](../07-qualidade/testes.md)) |
| Produção | Neon | `prod` | Conta real (etapa 24) |
| CI (`.github/workflows/ci.yml`) | Postgres de serviço com o banco `sitesetetoco_test` | `test` (credenciais falsas; o Cloudinary de teste só no `test:perf` e no grupo do e2e que sobe fotos) | Nenhuma (valores falsos: lint, tipos, formato, knip, contraste, `test:int`, `test:e2e` e `test:perf`, ver [testes](../07-qualidade/testes.md)) |
| Testes com internet (`.github/workflows/internet.yml`) | Igual ao da CI | `test` | Conta de teste (`test:net` e `test:sandbox`) |

A hospedagem de produção ainda não foi escolhida (etapa 23, [lançamento](../02-planejamento/lancamento.md)).

## Ler em seguida

- [Camadas](camadas.md): onde cada tipo de código deve morar.
- [Modelo de dados](modelo-de-dados.md) e [controle de acesso](controle-de-acesso.md).
- Fluxos: [pedido e pagamento](fluxos/pedido-e-pagamento.md), [fila e avisos](fluxos/fila-e-avisos.md), [carrinho](fluxos/carrinho.md), [frete](fluxos/frete.md), [busca](fluxos/busca.md).
- [Cache](cache.md) e [segurança](seguranca.md).
