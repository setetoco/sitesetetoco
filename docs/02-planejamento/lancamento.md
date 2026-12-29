# Lançamento

> Objetivo: lista única do que precisa estar pronto para a loja abrir. · Ler antes de: a etapa 24, ou qualquer mudança em conta, chave ou hospedagem de produção. · Fonte de verdade de: os bloqueios de lançamento.
> Conferido contra o código em: 2026-12-26, commit cb51da05.

**A regra (D-0071):** a loja não abre com nenhum item **L** aberto. O resto só fica aberto com OK do dono, item por item.

- Etapa **com** link: o texto inteiro e o "Onde" estão no [registro de pendências](pendencias.md), naquela seção.
- Etapa **sem** link: o item só existe aqui, e o texto inteiro é este. Ao fechar, ele vai para as [fechadas](../historico/pendencias-fechadas.md), como os outros.
- As contas e chaves daqui são as reais; nenhuma vai para o arquivo de ambiente local.

## Bloqueios

### Colocar no ar

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-2311 **L** | Hospedagem e domínio escolhidos | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2312 **L** | Banco de produção vazio no Neon, na região da hospedagem | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-1601 **L** | 1ª migração do banco e `payload migrate` antes do build | [16](pendencias.md#16--migrações-do-banco) |
| P-2208 **L** | O banco de produção com o conteúdo da loja: home, menus, categorias, filtros, frete, páginas | [22](pendencias.md#22--produtos-reais-dono-da-loja) |
| P-2313 **L** | Segredos da produção gerados de novo e guardados num cofre de senhas | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-1156 **L** | Agendador chamando a fila do pagamento a cada minuto | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2305 **L** | O build para sem o endereço da loja, e o endereço está certo no `robots.txt` e na home | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2306 **L** | A origem só aceita tráfego do proxy, e o cabeçalho do IP é confiável | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2303 **L** | Tempo máximo de função que cobre o pagamento | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-1706 **L** | Backup ligado e uma recuperação testada | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2407 **L** | Conta do dono criada com a loja fechada | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2319 **L** | Planos pagos, limites, aviso de gasto e o custo por mês aprovado | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2320 **L** | Loja fechada com senha até abrir | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2315 **L** | Rota de saúde e monitor de fora | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-2321 **L** | Um endereço só, com o login e uma gravação testados nele | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |

### Receber

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-2408 **L** | Ativar as credenciais de produção da aplicação da conta real (Suas integrações → Credenciais → Produção: setor, site e aceite dos termos; [guia oficial](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/go-to-production)). Ao criar a aplicação, escolher a API de Orders (P-2435). **Começa já** | 23 |
| P-2410 **L** | Credenciais `APP_USR-` da conta real no ambiente de produção e no MCP do Mercado Pago (a mesma conta nos dois) | 23 |
| P-2411 **L** | Webhook com a URL fixa de produção em HTTPS (`https://<domínio>/api/payments/mercadopago/webhooks`), no modo produção, evento "Order (Mercado Pago)", e a chave secreta nova no ambiente. Fecha na 23 com o endereço cadastrado e o aviso provado no PC, pelo roteiro do [desenvolvimento local](../08-operacao/desenvolvimento-local.md). Na compra real (P-2431), fechar a aba logo depois de pagar e conferir no pedido o evento com a origem "Aviso do Mercado Pago" | 23 |
| P-2413 **L** | Conferir a conta real antes de abrir: ler `GET /users/me` com a chave dela e ver `id`, `site_id` `MLB` e `tags` sem `test_user` (o prefixo da chave não serve: teste e produção são `APP_USR-`). A loja no ar confere o mesmo antes de cobrar (`src/payments/mercadopago/account.ts`): com conta de teste ou resposta diferente dessa, ela abre com o pagamento indisponível | 23 |
| P-2415 **L** | Chave Pix cadastrada na conta de produção | 24 |
| P-2409 **L** | Parcelamento vendedor (sem juros para o cliente) até 3x ligado na conta real (decisão do dono, D-0019). Sem ele, o cliente paga juros numa compra anunciada "sem juros" (no teste, provado em 05/12/2026) | 24 |
| P-2429 **L** | Medir quanto a busca do Mercado Pago demora a achar um pagamento | [24](pendencias.md#24--compra-real) |
| P-1510 **L** | Um jeito de liberar a cliente quando o Mercado Pago recusa o reembolso | [15](pendencias.md#15--estorno-e-reembolso) |
| P-2445 **L** | Uma saída para a cliente quando o cartão fica em análise e o Mercado Pago não deixa cancelar | [15](pendencias.md#15--estorno-e-reembolso) |
| P-2434 **L** | Resposta do suporte do Mercado Pago sobre a contestação ganha pela loja | [24](pendencias.md#24--compra-real) |

### Produtos e envio

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-1419 **L** | Lista do que a loja vende, não vende e por onde envia | [14](pendencias.md#14--admin-pedidos-estoque-clientes) |
| P-2210 **L** | Embalagem escolhida e testada, com peso e medidas | [22](pendencias.md#22--produtos-reais-dono-da-loja) |
| P-2211 **L** | Produtos reais cadastrados e conferidos | [22](pendencias.md#22--produtos-reais-dono-da-loja) |
| P-2418 **L** | Trocar para a conta oficial do Melhor Envio: `MELHOR_ENVIO_TOKEN` de produção, `MELHOR_ENVIO_ENV=production` e `MELHOR_ENVIO_CONTACT_EMAIL` com o e-mail da loja, na configuração do servidor (nunca no arquivo de ambiente local). Dev e testes usam o sandbox com um e-mail só de testes (decisão do dono, 13/11/2026). **Começa já** | 23 |
| P-2420 **L** | Preencher no painel ("Frete") o CEP de onde os pacotes saem, os dias para postar e os serviços. Vazio, nenhuma cliente consegue frete nem compra: a produção não recebe o seed | 22 |
| P-1418 **L** | Pedido marcado enviado e entregue, com o código de rastreio para a cliente | [14](pendencias.md#14--admin-pedidos-estoque-clientes) |
| P-2426 **L** | Como o produto volta na desistência | [21](pendencias.md#21--políticas-lgpd-trocas) |

### Falar com o cliente e com o dono

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-1201 **L** | E-mail saindo do domínio da loja e chegando na caixa de entrada | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-1204 **L** | E-mail que confirma a compra | [12](pendencias.md#12--e-mails-de-pedido) |
| P-1220 **L** | E-mail ao dono a cada pedido pago | [12](pendencias.md#12--e-mails-de-pedido) |
| P-1914 **L** | E-mail ao dono quando a loja não consegue conferir um pagamento anterior e a cliente fica sem comprar, e um jeito de liberá-la | [15](pendencias.md#15--estorno-e-reembolso) |
| P-2469 **L** | O aviso do painel de e-mail que não saiu acende também com a chave do Resend escrita errada | [11.2](pendencias.md#112--acertos) |
| P-2109 **L** | Canal de atendimento e formulário de contato que chega ao dono | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2316 **L** | Guia do dono | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |

### Empresa e lei

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-2110 **L** | Empresa pronta para vender | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2111 **L** | Nome final da loja | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2112 **L** | Símbolo de acessibilidade | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2113 **L** | Consulta ao advogado | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2424 **L** | No painel, "Rodapé" → "Dados da empresa e políticas": razão social, CNPJ, endereço, e-mail e telefone reais (sem "Conteúdo de exemplo") e os links das páginas de trocas e devoluções, arrependimento e privacidade (Decreto 7.962/2013; P-1146). Sem e-mail e telefone, o aviso de arrependimento do checkout ("fale com a gente pelo e-mail ou telefone abaixo") aponta para nada. O rodapé da loja não mostra esses links, só o do checkout: pô-los também numa coluna dele. O WhatsApp é a P-2105 | 22 |
| P-2101 **L** | Política de privacidade | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2108 **L** | Trocas, arrependimento, Termos de uso e páginas de ajuda | [21](pendencias.md#21--políticas-lgpd-trocas) |
| P-2314 **L** | Nota fiscal | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |

### Proteger o cliente

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-1183 **L** | Troca de senha ou de e-mail que nenhuma outra gravação desfaz | [17](pendencias.md#17--segurança) |
| P-1733 **L** | A conferência do pagamento anterior reaproveita a última leitura da tentativa encerrada | [17](pendencias.md#17--segurança) |
| P-1740 **L** | Formulários de senha da conta com envio seguro quando o script da página ainda não está ativo | [11.2](pendencias.md#112--acertos) |
| P-1182 **L** | Link "Não fui eu" no aviso de e-mail trocado | [13](pendencias.md#13--conta-do-cliente) |
| P-2417 **L** | Chaves reais do Turnstile, criadas só para o domínio da loja (P-1721) e presentes já no build (P-2305). A subida da loja no ar recusa a chave de teste da Cloudflare (`src/lib/startup/readyToServe.ts`) | 23 |
| P-2025 **L** | Compra conferida num celular de verdade e no Safari | [24](pendencias.md#24--compra-real) |
| P-2427 **L** | CSP conferida no Safari e no Firefox | [24](pendencias.md#24--compra-real) |
| P-2436 **L** | "Voltar" depois de sair da conta, conferido no Safari | [24](pendencias.md#24--compra-real) |
| P-2441 **L** | Faixa de aviso a quem usa Safari antigo (iPhone parado no iOS 15), que a loja não atende | [11.2](pendencias.md#112--acertos) |
| P-2317 **L** | Contas no nome da empresa, com 2 etapas | [23](pendencias.md#23--domínio-hospedagem-nota-fiscal-dono-da-loja) |
| P-1302 **L** | Avisos da conta só com texto da loja | [13](pendencias.md#13--conta-do-cliente) |

### Prova final

| ID | O que precisa estar pronto | Etapa |
| --- | --- | --- |
| P-2431 **L** | Compra real, com a loja ainda fechada | [24](pendencias.md#24--compra-real) |

## O que falta conferir (não bloqueia sozinho)

Estes itens só existem aqui. Todos fecham na etapa 24.

### Loja

| ID | Item | Onde |
| --- | --- | --- |
| P-2401 | `pnpm check:launch` sai 0 (sobras do template; lista abaixo). Depende da P-2039 (falso positivo do detector), da P-2402, da P-2207 (o formulário de contato em inglês) e da P-1331 (o WhatsApp de exemplo num teste). O que existe só no banco (menus e páginas do painel) é conferido à mão | `scripts/launch/` |
| P-2402 | Apagar `src/endpoints/seed/homeExamples.ts` (textos fictícios do protótipo) e o que o usa no seed | `src/endpoints/seed/` |
| P-2403 | Rever a finalidade "Proteção": o título e a frase do cartão no bloco "Compre por finalidade" e o nome da finalidade no catálogo. Veio do protótipo, mas conflita com "Bloqueia publicação" (promessa de resultado espiritual). Texto: dono | `src/endpoints/seed/home.ts`, `src/endpoints/seed/catalogProducts.ts`, `src/endpoints/seed/homeExamples.ts`, `src/endpoints/seed/index.ts`; `docs/04-frontend/texto.md` |
| P-2404 | Botão dourado do hero, mantido por fidelidade ao protótipo, embora o dourado seja a ação de compra: o dono pode rever | `docs/04-frontend/componentes.md` (Componentes 2) |

### Mercado Pago (conta real)

O que só um caso real prova no código (contestação, 3DS, `frame-src`) está na [seção 24 do registro](pendencias.md#24--compra-real).

| ID | Item |
| --- | --- |
| P-2406 | Desconto do Pix e parcelas: decisão final com as taxas do painel (hoje provisórios), em `PAYMENT` de `src/lib/payment.ts`. O preço dos produtos só fecha depois dela (P-2211) |
| P-2412 | Escolher o prazo de recebimento do cartão (na hora, 14 ou 30 dias). Decidir junto com a P-2406: muda a taxa |
| P-2414 | O centavo das parcelas (o texto da loja, "3x de R$ 10,97 sem juros (total R$ 32,90)", é decisão do dono de 17/12/2026): em 3x de R$ 45,34 o pagamento registrou R$ 45,33 e a order R$ 45,34 (05/12/2026). A loja confere pelo total da order; ver como aparece no painel e no repasse |
| P-2416 | Rodar o checklist oficial de qualidade do Mercado Pago na aplicação de produção, a da API de Orders (P-2435), com as credenciais de produção, antes da compra real, no painel ou no PC do dono (MCP `quality_checklist`) |
| P-2425 | 3DS na conta real (a loja o pede em `on_fraud_risk`, D-0039): confirmar se ele precisa ser liberado na conta (uma loja parceira diz que sim; a documentação não diz) e ver um desafio de verdade na tela, com usuário de teste e credenciais de produção, como a referência da API sugere, ou perguntando ao suporte. No sandbox o desafio nunca apareceu (11 e 15/12/2026); a tela foi feita pela documentação |
| P-2428 | Conferir com um Visa de verdade que as parcelas sem juros aparecem, na mesma conferência da P-2409. No sandbox, o Visa de teste da página oficial só recebe 1x do Mercado Pago (sem 2x nem 3x, também no formulário), enquanto a loja diz "3x sem juros" ao lado; o Mastercard de teste recebe as 3 (medido em 15/12/2026) |

### Melhor Envio (frete)

| ID | Item |
| --- | --- |
| P-2419 | Anotar a validade do token de produção (o do sandbox vence em 13/11/2027) e ligar o alerta P-1902 |
| P-2422 | Feriados da origem (`originHolidays` em `src/lib/shipping/deliveryDate.ts`) valem para Santo André: rever se a cidade de postagem mudar, no mesmo momento da P-2420 |
| P-2423 | Orientar o dono a não configurar acréscimo de dias ou de preço no painel do Melhor Envio (a regra fica no código e no painel da loja) |

## Sobras do template (o que o `check:launch` acusa)

O `pnpm check:launch` varre `src/`, `tests/`, `public/`, 8 arquivos da raiz (`ROOT_FILES`, em `scripts/launch/run.ts`; os outros arquivos de configuração da raiz ficam de fora) e o arquivo de ambiente local. Fica fora do `test:int` de propósito. Em 26/12/2026, sem o arquivo de ambiente: 25 ocorrências. Contagem por data no [histórico do roadmap](../historico/roadmap-historico.md).

| Categoria | O que falta sair |
| --- | --- |
| Stripe | Nada: saiu na etapa 5; o detector continua vigiando |
| Marca do Payload | E-mail `dev@payloadcms.com` do usuário de teste (`tests/helpers/seedUser.ts`). No arquivo de ambiente local, também reprova `COMPANY_NAME`, `SITE_NAME`, `TWITTER_CREATOR` ou `TWITTER_SITE` com o valor do exemplo |
| Segredo do exemplo | Nada no código. Reprova `PAYLOAD_SECRET` ou `PREVIEW_SECRET` com o valor do exemplo do Payload no arquivo de ambiente local |
| Fora do Brasil | O `USD` de propósito em `tests/int/mercadopago-initiate-retry.int.spec.ts`, `tests/int/mercadopago-initiate-old-pix.int.spec.ts` e `tests/int/mercadopago-webhook.int.spec.ts` (prova de que moeda errada é recusada) e o país `ZZ` de propósito em `tests/int/clean-rest-errors.int.spec.ts`, que esta categoria não deixa marcar como exceção: ajustar o teste ou o detector. O detector também acusa `London` e país diferente de BR |
| Banco do exemplo | Nada: o `README.md` do template foi reescrito em 08/12/2026; o detector continua vigiando |
| Navegação do exemplo | A opção "Payload" de um e2e (`tests/e2e/frontend.e2e.spec.ts`) |
| Exemplo do protótipo | `BEMVINDO`, CNPJ e WhatsApp fictícios e o "+12 mil" em `src/endpoints/seed/homeExamples.ts` (P-2402); o mesmo WhatsApp fictício em `tests/int/link-url.int.spec.ts` |
| Texto em inglês | O formulário de contato do seed (`src/endpoints/seed/contact-form.ts`, P-2207) e o título de um teste em `tests/e2e/frontend.e2e.spec.ts`. Também acusa 9 textos em português (falso positivo do detector, P-2039). Exceção só na própria linha, com motivo: `// check-launch-ok: <motivo>` (nunca para as outras categorias). Sem motivo, a linha reprova como "Exceção sem motivo" |
