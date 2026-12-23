# Lançamento

> Objetivo: checklist único do que precisa estar pronto antes da compra real (etapa 24) e do lançamento (etapa 25). · Ler antes de: a etapa 24, ou qualquer mudança em conta, chave ou hospedagem de produção. · Fonte de verdade de: os bloqueios de lançamento.
> Conferido contra o código em: 2026-12-23, commit 03f5385.

A etapa 24 não fecha com nenhum item aberto. IDs seguem o [registro de pendências](pendencias.md); o que só a conta real do Mercado Pago prova (P-1126, P-1122, P-1191, P-1192, P-1197) está lá, na seção 24.

## Bloqueios de lançamento

| ID | Bloqueio | Etapa que resolve |
| --- | --- | --- |
| P-1201 | Domínio verificado no Resend e, no ambiente de produção, `RESEND_API_KEY` e `EMAIL_FROM` desse domínio (sem eles a loja não sobe; ver [Resend](../06-integracoes/resend.md)) | 12 |
| P-1156 | Quem roda a fila do pagamento: o agendador da hospedagem chamando `GET /api/payload-jobs/run?queue=pagamentos` a cada minuto com o cabeçalho `Authorization: Bearer <CRON_SECRET>` (sem o `queue`, a rota roda só a fila `default`, vazia; a mesma chamada agenda a conferência periódica de 10 em 10 min e a limpeza dos limites), mesmo num servidor que fica de pé (o `autoRun` só liga depois de um pedido à `/api`); `CRON_SECRET` no ambiente (sem ele a loja não sobe); e `PAYMENT_QUEUE_AUTORUN_OFF` fora do ambiente da hospedagem | 23 |
| P-1601 | Migrações do banco ligadas (sem elas não há deploy) | 16 |
| P-1701 | Limite de chamadas por IP nas rotas públicas (decisão do dono, 07/12/2026). Feito no código; falta o que depende da hospedagem (ver a pendência) | 17 e 23 |
| P-2409 | Parcelamento vendedor (sem juros para o cliente) até 3x ligado na conta real do Mercado Pago (decisão do dono, 07/12/2026) | 24 |

## Loja

| ID | Item | Onde |
| --- | --- | --- |
| P-2401 | `pnpm check:launch` sai 0 (sobras do template; lista abaixo). O que existe só no banco (menus e páginas do painel) é conferido à mão | `scripts/launch/` |
| P-2402 | Apagar `src/endpoints/seed/homeExamples.ts` (textos fictícios do protótipo) e o que o usa no seed | `src/endpoints/seed/` |
| P-2403 | Revisar o título "Proteção" do bloco "Compre por finalidade": veio do protótipo, mas conflita com "Bloqueia publicação" (promessa de resultado espiritual) | `docs/04-frontend/texto.md` (Bloqueia publicação) |
| P-2404 | Botão dourado do hero, mantido por fidelidade ao protótipo, embora o dourado seja a ação de compra: o dono pode rever | `docs/04-frontend/componentes.md` (Componentes 2) |
| P-2405 | Um padrão só de nome de pasta em `src/components` e o que ficar de `src/utilities` vai para `src/lib` (decisão do dono, 01/12/2026). Entra na reorganização do código | `src/components/`, `src/utilities/` |
| P-2406 | Desconto do Pix e parcelas: decisão final com as taxas do painel (hoje provisórios) | `PAYMENT` em `src/lib/payment.ts` |
| P-2424 | No painel, "Rodapé" → "Dados da empresa e políticas": razão social, CNPJ, endereço, e-mail e telefone reais (sem "Conteúdo de exemplo") e os links das páginas de trocas e devoluções, arrependimento e privacidade (Decreto 7.962/2013; P-1146). Sem e-mail e telefone, o aviso de arrependimento do checkout ("fale com a gente pelo e-mail ou telefone abaixo") aponta para nada | Painel, global `footer` |
| P-2426 | Como o produto volta na desistência (por exemplo, um código de postagem dos Correios, pago pela loja): o rodapé do checkout promete "sem custo de devolução" (lei; D-0054). A desistência pela própria loja já existe (em Meus pedidos) | Política de trocas e devoluções, painel |
| P-2427 | A CSP bloqueando (D-0053) foi medida só no Chromium: conferir o checkout (Cartão, Pix, desafio do 3DS) e a conta no Firefox e no Safari; e, em qualquer navegador, o contato (vitrine) com o Turnstile de verdade, inclusive se o botão é pulado no modo `interaction-only` | `src/lib/csp.ts` |
| P-2407 | O banco de produção tem o admin, a conta do dono (D-0035), criada pela tela de 1º acesso do painel (o 1º usuário vira admin: `ensureFirstUserIsAdmin`). O cadastro da loja nunca cria admin e, com o banco sem usuário, não cria conta nenhuma (`signUp`): ninguém tira do dono a tela de 1º acesso | `src/collections/Users/hooks/ensureFirstUserIsAdmin.ts`, `src/lib/auth/account.ts` |

## Mercado Pago (conta real)

| ID | Item |
| --- | --- |
| P-2408 | Ativar as credenciais de produção da aplicação da conta real (Suas integrações → Credenciais → Produção: setor, site e aceite dos termos; [guia oficial](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/go-to-production)) |
| P-2409 **L** | Parcelamento vendedor até 3x ligado. Sem ele, o cliente paga juros numa compra anunciada "sem juros" (no teste, provado em 05/12/2026) |
| P-2410 | Credenciais `APP_USR-` da conta real no ambiente de produção e no MCP do Mercado Pago (a mesma conta nos dois) |
| P-2411 | Webhook com a URL fixa de produção em HTTPS (`https://<domínio>/api/payments/mercadopago/webhooks`), no modo produção, evento "Order (Mercado Pago)", e a chave secreta nova no ambiente |
| P-2412 | Escolher o prazo de recebimento do cartão (na hora, 14 ou 30 dias) |
| P-2413 | Conferir a conta pela API, não pelo prefixo da chave (teste e produção são `APP_USR-`): a conta de teste traz `test_user` em `GET /users/me`. Reprovar conta de teste em produção: feito na parte 6, passo 8 (`src/payments/mercadopago/account.ts`: na loja no ar, o pagamento confere `GET /users/me` antes de cobrar e fica indisponível com conta de teste ou resposta estranha). Falta medir a resposta da conta REAL (com `tags`, `site_id` `MLB` e `id`) antes de abrir a loja: sem isso, o pagamento pode ficar indisponível na estreia. O `test:net` já se recusa a rodar sem a marca (`tests/helpers/mercadopagoTestAccount.ts`) |
| P-2414 | O centavo das parcelas (o texto da loja, "3x de R$ 10,97 sem juros (total R$ 32,90)", é decisão do dono de 17/12/2026): em 3x de R$ 45,34 o pagamento registrou R$ 45,33 e a order R$ 45,34 (05/12/2026). A loja confere pelo total da order; ver como aparece no painel e no repasse |
| P-2415 | Chave Pix cadastrada na conta de produção. (O 3DS não fica desligado: a loja o pede em `on_fraud_risk` desde o passo 4.5 do checkout, D-0039; ver P-2425) |
| P-2425 | 3DS na conta real: confirmar se ele precisa ser liberado na conta (uma loja parceira diz que sim; a documentação não diz) e ver um desafio de verdade na tela, com usuário de teste e credenciais de produção, como a referência da API sugere, ou perguntando ao suporte. No sandbox o desafio nunca apareceu (11 e 15/12/2026); a tela foi feita pela documentação |
| P-2428 | No sandbox, o Visa de teste da página oficial só recebe 1x do Mercado Pago (sem 2x nem 3x, também no formulário), enquanto a loja diz "3x sem juros" ao lado; o Mastercard de teste recebe as 3. Conferir com um Visa de verdade, na conta real, que as parcelas sem juros aparecem (medido em 15/12/2026) |
| P-2416 | Rodar o checklist oficial de qualidade do Mercado Pago (MCP `quality_checklist`) com as credenciais de produção, antes da compra real |

## Turnstile (anti-robô)

| ID | Item |
| --- | --- |
| P-2417 | Chaves reais na hospedagem. A subida da loja no ar recusa a chave de teste da Cloudflare (parte 6, passo 3: `src/lib/startup/readyToServe.ts`) |

## Melhor Envio (frete)

| ID | Item |
| --- | --- |
| P-2418 | Trocar para a conta oficial: `MELHOR_ENVIO_TOKEN` de produção, `MELHOR_ENVIO_ENV=production` e `MELHOR_ENVIO_CONTACT_EMAIL` com o e-mail da loja, na configuração do servidor (nunca no arquivo de ambiente local). Dev e testes usam o sandbox com um e-mail só de testes (decisão do dono, 13/11/2026) |
| P-2419 | Anotar a validade do token de produção (o do sandbox vence em 13/11/2027) e ligar o alerta P-1902 |
| P-2420 | Trocar no painel ("Frete") o CEP de origem do seed (`09010000`) pelo CEP real de onde os pacotes saem |
| P-2421 | **feita** (parte 6, passo 3, 15/12/2026): a subida da loja no ar recusa `MELHOR_ENVIO_ENV` diferente de `production` (`src/lib/startup/readyToServe.ts`) |
| P-2422 | Feriados da origem (`originHolidays` em `src/lib/shipping/deliveryDate.ts`) valem para Santo André: rever se a cidade de postagem mudar |
| P-2423 | Orientar o dono a não configurar acréscimo de dias ou de preço no painel do Melhor Envio (a regra fica no código e no painel da loja) |

## Sobras do template (o que o `check:launch` acusa)

O `pnpm check:launch` varre `src/`, `tests/`, `public/`, os arquivos de configuração da raiz e o arquivo de ambiente local. Fica fora do `test:int` de propósito. Em 23/12/2026, sem o arquivo de ambiente: 23 ocorrências. Contagem por data no [histórico do roadmap](../historico/roadmap-historico.md).

| Categoria | O que falta sair |
| --- | --- |
| Stripe | Nada: saiu na etapa 5; o detector continua vigiando |
| Marca do Payload | E-mail `dev@payloadcms.com` do usuário de teste (`tests/helpers/seedUser.ts`). No arquivo de ambiente local, também reprova `COMPANY_NAME`, `SITE_NAME`, `TWITTER_CREATOR` ou `TWITTER_SITE` com o valor do exemplo |
| Segredo do exemplo | Nada no código. Reprova `PAYLOAD_SECRET` ou `PREVIEW_SECRET` com o valor do exemplo do Payload no arquivo de ambiente local |
| Fora do Brasil | O `USD` de propósito em `tests/int/mercadopago-initiate-retry.int.spec.ts`, `tests/int/mercadopago-initiate-old-pix.int.spec.ts` e `tests/int/mercadopago-webhook.int.spec.ts` (prova de que moeda errada é recusada), que esta categoria não deixa marcar como exceção: ajustar o teste ou o detector. O detector também acusa `London` e país diferente de BR |
| Banco do exemplo | Nada: o `README.md` do template foi reescrito em 08/12/2026; o detector continua vigiando |
| Navegação do exemplo | A opção "Payload" de um e2e (`tests/e2e/frontend.e2e.spec.ts`) |
| Exemplo do protótipo | `BEMVINDO`, CNPJ e WhatsApp fictícios e o "+12 mil" em `src/endpoints/seed/homeExamples.ts` (P-2402); o mesmo WhatsApp fictício em `tests/int/link-url.int.spec.ts` |
| Texto em inglês | O formulário de contato do seed (`src/endpoints/seed/contact-form.ts`, P-2207) e o título de um teste em `tests/e2e/frontend.e2e.spec.ts`. Também acusa 8 textos em português (falso positivo do detector, P-2039). Exceção só na própria linha, com motivo: `// check-launch-ok: <motivo>` (nunca para as outras categorias). Sem motivo, a linha reprova como "Exceção sem motivo" |
