# Visão geral da arquitetura

> Objetivo: mostrar as peças do sistema e como elas se ligam. · Ler antes de: qualquer mudança que atravesse mais de uma pasta de `src/`. · Fonte de verdade de: o desenho do sistema; os detalhes ficam nos docs ligados abaixo.
> Conferido contra o código em: 2026-12-09, commit fa12fbb.

## Em uma frase

Um único app Next.js serve a loja e o painel do Payload no mesmo processo, sobre um banco Postgres. Os serviços de fora são o Mercado Pago, o Melhor Envio, o ViaCEP, o Cloudinary e o Turnstile da Cloudflare.

## Desenho

```mermaid
flowchart LR
  cliente[Navegador do cliente]
  dono[Navegador do dono]
  subgraph app[App Next.js]
    loja["Loja<br/>src/app/(app)"]
    rotas["Rotas próprias<br/>/carrinho, /checkout, /busca"]
    payload["Payload: painel e API<br/>src/app/(payload)"]
    regras["Regras<br/>src/lib, src/payments"]
  end
  db[(Postgres)]
  mp[Mercado Pago<br/>API de Orders]
  me[Melhor Envio]
  vc[ViaCEP]
  cld[Cloudinary]
  ts[Turnstile]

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
  payload -->|enviar foto| cld
  mp -->|webhook assinado| payload
```

## As peças

| Peça | Onde | O que faz |
| --- | --- | --- |
| Loja | `src/app/(app)/` | Páginas do cliente: home, catálogo, produto, busca, carrinho, checkout, conta |
| Rotas próprias | `route.ts` dentro de `src/app/(app)/` | JSON que a loja usa fora da API do Payload: frete, estoque, estado da compra, Pix aberto, sugestões. Ver [rotas e API](../05-backend/rotas-e-api.md) |
| Painel e API do Payload | `src/app/(payload)/` | Painel do dono em `/admin` e API REST em `/api` (carrinho, pagamento, conta, webhook) |
| Modelo de dados | `src/collections/`, `src/globals/`, `src/fields/`, `src/plugins/index.ts` | Coleções, globais e campos. Ver [modelo de dados](modelo-de-dados.md) |
| Regras de acesso | `src/access/` e as regras do plugin de e-commerce | Quem lê e escreve o quê. Ver [controle de acesso](controle-de-acesso.md) |
| Pagamento | `src/payments/mercadopago/`, `src/lib/checkout/`, `src/lib/payment.ts` | Cobrança e liquidação. Ver [pedido e pagamento](fluxos/pedido-e-pagamento.md) |
| Regras da loja | `src/lib/` | Carrinho, catálogo, produto, frete, busca, cache |
| Componentes | `src/components/` | Telas e peças de UI |
| Banco | Postgres com a extensão `pg_trgm` | Dados do Payload, o índice de busca e os contadores do limite por IP (`rate_limits`) |

## Serviços de fora

| Serviço | Para quê | Quem chama | Doc |
| --- | --- | --- | --- |
| Mercado Pago | Cobrar no Pix e no cartão; avisar o pagamento por webhook | Servidor (`src/payments/mercadopago/client.ts`) e o SDK do cartão no navegador | [Mercado Pago](../06-integracoes/mercado-pago.md) |
| Melhor Envio | Preço e prazo do frete | Servidor (`src/lib/shipping/melhorEnvio.ts`) | [Melhor Envio e ViaCEP](../06-integracoes/melhor-envio-e-viacep.md) |
| ViaCEP | Cidade, UF, rua e bairro do CEP | Servidor (`src/lib/shipping/viaCep.ts`) | [Melhor Envio e ViaCEP](../06-integracoes/melhor-envio-e-viacep.md) |
| Cloudinary | Guardar e servir as fotos | Painel (plugin de armazenamento) e o navegador pelo CDN | [Cloudinary](../06-integracoes/cloudinary.md) |
| Turnstile | Barrar robô no pagamento | Widget no navegador; conferência no servidor (`src/lib/turnstile.ts`) | [Turnstile](../06-integracoes/turnstile.md) |

E-mail: o Payload envia pelo Resend (`emailAdapter` em `src/lib/email.ts`, [Resend](../06-integracoes/resend.md)). Os e-mails do pedido (confirmação, Pix pendente) são da etapa 12.

## Conferências na subida

O app para na subida, com o nome da variável e nunca o valor, quando falta configuração. As chamadas ficam no topo de `src/plugins/index.ts`.

| Conferência | Onde | Em produção | Fora dela |
| --- | --- | --- | --- |
| Cloudinary: as 4 variáveis e a pasta `dev`, `test` ou `prod` | `cloudinaryEnv` em `src/lib/cloudinaryEnv.ts` | Para | Para |
| Melhor Envio: token, ambiente e e-mail de contato | `melhorEnvioEnv` em `src/lib/shipping/env.ts` | Para | Para |
| Turnstile: as duas chaves | `checkTurnstileAtStartup` em `src/lib/turnstile.ts` | Para sem chave; avisa com chave de teste | Usa a chave de teste |
| Chave pública do Mercado Pago | `mercadoPagoPublicKey` em `src/lib/mercadoPagoPublicKey.ts` | Para | Fica vazia; o Pix segue |
| Cabeçalho com o IP do cliente (`TRUSTED_IP_HEADER`) | `checkTrustedIpHeaderAtStartup` em `src/lib/rateLimit/clientIp.ts` | Para (o `next build` fica de fora) | Usa o último item do `x-forwarded-for` |
| Endpoints do plugin que a loja envelopa | `guardInitiate`, `lockCartEdits`, `withoutPluginMerge` | Para se o plugin mudar o endpoint | Igual |

O token de acesso e a chave do webhook do Mercado Pago não são conferidos na subida: faltando, o pagamento e o webhook respondem 503 na hora do uso (ver [Mercado Pago](../06-integracoes/mercado-pago.md) e P-1713). A lista completa das variáveis está em [variáveis de ambiente](../08-operacao/ambiente.md).

## Ambientes

| Ambiente | Banco | Pasta do Cloudinary | Mercado Pago |
| --- | --- | --- | --- |
| Desenvolvimento | Postgres local `sitesetetoco_dev` | `dev` | Conta de teste |
| Testes | Postgres local `sitesetetoco_test` (arquivo de ambiente de teste) | `test` | Conta de teste (só o `test:net` e o `test:sandbox` falam com ela; o e2e usa o SDK falso e respostas simuladas, ver [testes](../07-qualidade/testes.md)) |
| Produção | Neon | `prod` | Conta real (etapa 24) |
| CI (`.github/workflows/ci.yml`) | Postgres de serviço com o banco `sitesetetoco_test` | `test` (credenciais falsas, nada é enviado) | Nenhuma (valores falsos; só lint, tipos, formato, knip, contraste e `test:int`, ver [testes](../07-qualidade/testes.md)) |

A hospedagem de produção ainda não foi escolhida (etapa 23, [lançamento](../02-planejamento/lancamento.md)).

## Ler em seguida

- [Camadas](camadas.md): onde cada tipo de código deve morar.
- [Modelo de dados](modelo-de-dados.md) e [controle de acesso](controle-de-acesso.md).
- Fluxos: [pedido e pagamento](fluxos/pedido-e-pagamento.md), [carrinho](fluxos/carrinho.md), [frete](fluxos/frete.md), [busca](fluxos/busca.md).
- [Cache](cache.md) e [segurança](seguranca.md).
