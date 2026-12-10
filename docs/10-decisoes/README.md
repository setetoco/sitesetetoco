# Decisões

> Objetivo: registrar o que o dono decidiu, quando e por quê, para ninguém desfazer sem saber. · Ler antes de: mudar algo que parece estranho ou que outra regra contradiz. · Fonte de verdade de: as decisões de produto, arquitetura e processo.
> Conferido contra os docs e o código em: 2026-12-09, commit fa12fbb.

Uma linha por decisão, a mais nova em cima. "Motivo: não registrado" quer dizer que a decisão foi anotada sem o porquê; o dono pode completar. O ID nunca muda nem é reaproveitado; decisão trocada ganha linha nova que termina com "Substitui D-NNNN". Os docs citam o ID. As decisões miúdas de tela e texto (ex.: "Entrar fica visível no celular") continuam escritas nas regras de [frontend](../04-frontend/README.md), junto do que elas decidem.

As regras de trabalho do Claude Code (o `CLAUDE.md` e o que está em `.claude/`, descritos em [claude-code.md](../09-engenharia/claude-code.md)) seguem as decisões D-0031 e D-0032.

## Propostas (ADR)

Mudança grande de arquitetura ou de ferramenta é proposta num ADR em `adr/`, com contexto, opções, decisão proposta e consequências ([modelo](../09-engenharia/documentacao.md)). Proposta não é decisão: só vira linha da tabela abaixo, com ID, quando o dono aprova. O dono autorizou (07/12/2026) trocar, adicionar ou substituir item da stack quando for comprovadamente melhor; cada troca continua com o seu ADR e entra no código na camada certa da reorganização (D-0022).

| ADR | Status | Assunto | Quando entra |
| --- | --- | --- | --- |
| [0001](adr/0001-marcar-modulos-de-servidor.md) | proposta | Marcar os módulos de servidor com `server-only` | Espera o OK do dono; a camada de backend fechou sem ela |
| [0002](adr/0002-fixar-versao-do-pnpm.md) | aceita (D-0027) | Fixar a versão do pnpm (12.25.1) e limpar a configuração sem efeito (P-2028) | Feita na camada de configuração |
| [0003](adr/0003-atualizacao-de-dependencias.md) | proposta | Dependabot com espera de 7 dias para atualizar dependências | Etapa 20, com a CI |

## Registro

| ID | Data | Decisão | Motivo | Vale em |
| --- | --- | --- | --- | --- |
| D-0041 | 2026-12-09 | O checkout novo parte do fluxo ideal (docs oficiais do Payload e do Mercado Pago); código antigo do checkout só é reaproveitado depois de provado certo, e o dono é avisado do que foi reaproveitado e por quê | Pedido do dono: o checkout antigo tem erros e excesso; a auditoria de 09 e 10/12 confirmou | [pendências](../02-planejamento/pendencias.md), "Checkout novo" |
| D-0040 | 2026-12-09 | Estoque sem reserva: baixa só quando o pagamento está pago, nunca fica negativo; pago sem estoque vira pedido marcado com aviso ao dono | Requisito R17, por delegação do dono; reserva pede prazo e limpeza que a 1ª venda não precisa | [pendências](../02-planejamento/pendencias.md), P-1139 e P-1141 |
| D-0039 | 2026-12-09 | Cartão com 3DS em `on_fraud_risk` e tela "em análise" para pagamento pendente | Requisitos R26 e R28, por delegação do dono; a API de Orders não tem modo binário (conferido no Mercado Pago em 10/12), então "em análise" sempre pode acontecer | [pendências](../02-planejamento/pendencias.md), P-1131 |
| D-0038 | 2026-12-09 | Estorno e contestação marcam o pedido e avisam o dono; reembolso feito à mão até a etapa 15 | Requisito R18, por delegação do dono; hoje o aviso de estorno é ignorado (auditoria, G2) | [pendências](../02-planejamento/pendencias.md), P-1122 |
| D-0037 | 2026-12-09 | Conferência periódica dos pagamentos pelos Jobs do Payload | Requisito R14, por delegação do dono; sem ela, aviso perdido vira pago sem pedido (auditoria, G3) | [pendências](../02-planejamento/pendencias.md), P-1121 |
| D-0036 | 2026-12-09 | Compra só com conta da cliente, criada ou com login dentro do checkout, sem sair dele; o visitante monta o carrinho e a conta é pedida em "Finalizar compra"; o carrinho junta no login; pedido fica em "Meus pedidos" e "Encontrar pedido" sem login sai. D-0016 continua | Pedido do dono (R1, R2); R15 e R29 por delegação dele | [pendências](../02-planejamento/pendencias.md), P-1119 e P-1142 |
| D-0035 | 2026-12-09 | A loja tem um só admin, a conta do dono; ninguém é promovido de cliente a admin | Decisão do dono: sem equipe no painel. Por isso a promoção com senha de 8 a 14 caracteres (P-1705) não acontece | [controle de acesso](../03-arquitetura/controle-de-acesso.md), "Um só admin"; [segurança](../03-arquitetura/seguranca.md) |
| D-0034 | 2026-12-09 | Senha mínima de 15 caracteres no painel e 8 na conta da cliente, até 64, com lista de senhas comuns, conferida no servidor; sem regra de composição; textos de erro aprovados pelo dono | NIST SP 800-63B-4: 15 quando a senha é a única proteção (o painel ainda não tem 2 etapas), 8 com outra proteção ou menos risco; composição obrigatória não ajuda | [segurança](../03-arquitetura/seguranca.md) |
| D-0033 | 2026-12-09 | Cabeçalhos de segurança já em toda resposta; a CSP fica para a camada do checkout; HSTS sem `includeSubDomains` nem `preload` até o domínio estar decidido | Com nonce, a CSP faz o Next 16 renderizar toda página na hora, e os scripts de fora são do checkout (Mercado Pago, Turnstile) | [segurança](../03-arquitetura/seguranca.md), seção Cabeçalhos |
| D-0032 | 2026-12-09 | O "Pronto" tem 3 níveis: a cada mudança, só o que ela toca; a cada commit, a checagem rápida do ramo; antes do push, a bateria completa, uma vez, no PC do dono. O `pnpm build` separado sai: o `test:perf` já faz o build | A bateria completa a cada lote deixava tudo lento, e a segurança é a mesma, porque nada chega ao GitHub sem ela | [Pronto](../07-qualidade/pronto.md) |
| D-0031 | 2026-12-09 | Os arquivos do Claude Code entram agora, antes do fim do projeto: todas as regras no `CLAUDE.md`; o `AGENTS.md` fica só com o que o Next escreve; o detalhe vai para regras por pasta, skills e docs. Substitui D-0021 | Pedido do dono: as regras lentas e espalhadas atrasavam todo o resto | [Claude Code](../09-engenharia/claude-code.md) |
| D-0030 | 2026-12-08 | Nome de categoria único, como nas outras listas do catálogo | Duas "Velas" confundiriam o dono no painel e o cliente no menu. O índice único é sensível a maiúsculas, mas "velas" e "Velas " geram o mesmo slug, que também é único, e são recusadas (conferido em 08/12/2026); só passam se o dono trocar o slug à mão | `src/collections/Categories.ts` |
| D-0029 | 2026-12-08 | As migrações do banco nascem na etapa 16, logo antes do deploy; até lá o dev segue com o ajuste automático (push) | É o fluxo da documentação do Payload; criar agora obrigaria uma migração nova a cada mudança das etapas seguintes | [banco e migrações](../08-operacao/banco-e-migracoes.md) |
| D-0028 | 2026-12-08 | Sai o `cross-env`: os scripts do `package.json` passam o `NODE_OPTIONS` direto | Ele só serve no Windows; a loja roda em Linux (dev e hospedagem) | `package.json` |
| D-0027 | 2026-12-08 | pnpm 12.25.1 fixo no `packageManager`; se quebrar, volta para a 11.29.0 | Versão atual; a 10 está duas versões atrás | [ADR 0002](adr/0002-fixar-versao-do-pnpm.md) |
| D-0026 | 2026-12-08 | Commits novos com o resumo em português do Brasil e autor `setetoco`, inclusive os feitos pelo Claude | Igual ao resto do projeto e à língua do dono | [git](../09-engenharia/git.md) |
| D-0025 | até 2026-11-13 | Logo: heptagrama {7/3} "Sete Linhas" em traço, as sete linhas da Umbanda; nome em maiúsculas com o "7" dourado | As sete linhas da Umbanda (o motivo além disso não foi registrado; a citação antiga "ADR-0016" não tinha documento) | [logo](../04-frontend/logo.md), [marca](../04-frontend/marca.md) |
| D-0024 | 2026-12-07 | Documentação toda em português do Brasil; nomes de código como estão | Dono escreve e lê em português | [guia de escrita](../09-engenharia/documentacao.md) |
| D-0023 | 2026-12-07 | A documentação segue a estrutura em 10 categorias (produto a decisões) + histórico, com índice e teste de caminhos | Docs simples demais faziam o Claude se perder num projeto grande | [índice](../README.md) |
| D-0022 | 2026-12-07 | Organizar o repositório inteiro na ordem: documentação, configuração, backend, frontend, testes e segurança; o checkout e o pagamento por último. No caminho entraram as camadas de dados (depois da configuração), revisão visual (depois do frontend) e arquivos do Claude Code (D-0031); a ordem feita está no roadmap | O checkout é recente e tem muitos problemas | [roadmap](../02-planejamento/roadmap.md) |
| D-0021 | 2026-12-07 | `CLAUDE.md`, `AGENTS.md`, o doc das ferramentas do Claude, `.claude/` e toda configuração do Claude Code são a última coisa do projeto | Escrevê-los só depois de o projeto estar reorganizado | [roadmap](../02-planejamento/roadmap.md) |
| D-0020 | 2026-12-07 | Limite de chamadas por IP nas rotas públicas é bloqueio de lançamento | Rotas que leem o banco ou o Mercado Pago a cada pedido | [pendências](../02-planejamento/pendencias.md) P-1701 |
| D-0019 | 2026-12-07 | Parcelamento vendedor até 3x ligado na conta real é bloqueio de lançamento | Sem ele o cliente paga juros numa compra anunciada "sem juros" | [lançamento](../02-planejamento/lancamento.md) P-2409 |
| D-0018 | 2026-12-07 | O pagamento tira do carrinho só o que pagou; o carrinho com sobra segue aberto e pode ser pago de novo | não registrado | [regras de negócio](../01-produto/regras-de-negocio.md) |
| D-0017 | 2026-12-07 | Versão do carrinho: sobe a cada pagamento que vira pedido; define "pagamento em dobro" | não registrado | `src/fields/checkoutVersion.ts` |
| D-0016 | 2026-12-07 | Segredo do carrinho de convidado no cabeçalho `X-Cart-Secret`, nunca na URL | A URL fica no log da hospedagem e do `next dev` | `patches/@payloadcms__plugin-ecommerce@3.94.2.patch`, `src/collections/Carts/cartSecretFromHeader.ts` |
| D-0015 | 2026-12-07 | 503 "Estamos conferindo seu pagamento anterior": opção 1 (rota só de leitura `/checkout/anterior`, liquidação só pelo `settlePayment`) | Nenhum caminho novo de criar pedido | P-1112 |
| D-0014 | 2026-12-07 | A etapa 11 fecha enxuta; a arrumação vai para a etapa 11.1 | Fechar o que é dinheiro e dado do cliente primeiro | [plano da 11.1](../historico/superpowers/plans/2026-12-07-organizacao-checkout.md) |
| D-0013 | 2026-12-05 | Pagamento pela API de Orders do Mercado Pago (no lugar da de Payments); parcelamento até 3x sem juros, a loja paga | Decisões da seção 6 do plano de migração | [plano da migração](../historico/superpowers/plans/2026-12-05-migracao-orders-api.md) |
| D-0012 | 2026-12-03 | Login com Google fica para depois da 1ª venda | Fora do escopo mínimo | [escopo](../01-produto/escopo.md) |
| D-0011 | 2026-12-03 | Banner de cookies só se a loja guardar no navegador algo não estritamente necessário | LGPD sem banner desnecessário | P-2104 |
| D-0010 | 2026-12-01 | Pix com tela própria da loja; cartão pelo Card Payment Brick do Mercado Pago | não registrado | [tela do checkout](../04-frontend/telas/checkout.md) |
| D-0009 | 2026-12-01 | Saem `FormItem`, `FormError` e `Message` do template; um padrão só de pasta em `src/components`; `src/utilities` vai para `src/lib` | não registrado | P-1302, P-2405 |
| D-0008 | 2026-12-01 | E2e em paralelo só depois das migrações do banco | O ajuste automático do schema disputa o mesmo banco | P-2006 |
| D-0007 | 2026-11-24 | Postgres local no dev e nos testes é provisório; a produção usa Neon e nasce pelas migrações (nada copiado do dev) | A cota grátis do Neon estourou em 12/11/2026 | [banco](../08-operacao/banco-e-migracoes.md) |
| D-0006 | 2026-11-24 | O CPF do comprador é guardado (só o admin lê) e a Política de privacidade cita isso | Nota fiscal e entrega | P-2101 |
| D-0005 | 2026-11-13 | Melhor Envio: sandbox com e-mail só de testes no dev; conta oficial com o e-mail da loja no lançamento | não registrado | P-2418 |
| D-0004 | 2026-11-10 | Faxina das molduras do template (`components/Media`, `Grid`) antes da etapa 21 | não registrado | P-1309 |
| D-0003 | 2026-11-10 | Cache Components: trocar a loja inteira de uma vez, nunca uma página só | O Next 16 recomenda `use cache` no lugar de `unstable_cache` | P-2009 |
| D-0002 | 2026-11-09 | Busca por trigramas em SQL pelo Drizzle do próprio adaptador (exceção ao "sem Drizzle direto") | não registrado | `src/lib/search/query.ts` |
| D-0001 | 2026-11-03 | Pix com 5% de desconto e código que vale 1 h; cartão até 3x sem juros; boleto depois da 1ª venda. Valores provisórios até a etapa 24 | Condições iniciais da loja | [regras de negócio](../01-produto/regras-de-negocio.md) |
