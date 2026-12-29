# Documentação da loja

> Objetivo: mapa de toda a documentação. · Ler antes de: qualquer tarefa. · Fonte de verdade de: onde cada assunto está escrito.
> Conferido contra o repositório em: 2026-12-26, commit cb51da05.

A documentação segue a estrutura abaixo (D-0023). Todo doc do repositório aparece neste índice. Dois testes reprovam doc fora dele, caminho, link ou ID citado que não existe e registros que se contradizem ([guia de escrita](09-engenharia/documentacao.md)).

## Como usar

| Vou… | Leia |
| --- | --- |
| Começar qualquer trabalho | este índice, o [glossário](glossario.md), a [visão](01-produto/visao.md), o [escopo](01-produto/escopo.md) e o [roadmap](02-planejamento/roadmap.md) |
| Mexer em preço, pagamento, estoque ou frete | [regras de negócio](01-produto/regras-de-negocio.md) |
| Mexer num fluxo que atravessa telas | [jornadas](01-produto/jornadas.md) |
| Saber o que falta numa etapa | [pendências](02-planejamento/pendencias.md) |
| Achar um `P-xxxx` citado no código que já fechou | [pendências fechadas](historico/pendencias-fechadas.md) |
| Mexer em conta, chave ou hospedagem de produção | [lançamento](02-planejamento/lancamento.md) |
| Mudar algo que já foi decidido | [decisões](10-decisoes/README.md) |
| Entender como as partes se ligam | [visão geral da arquitetura](03-arquitetura/visao-geral.md) e [camadas](03-arquitetura/camadas.md) |
| Mexer em pagamento, carrinho, frete ou busca | o fluxo em `03-arquitetura/fluxos/` e a integração em `06-integracoes/` |
| Mexer em coleção, campo, acesso, rota ou painel | [modelo de dados](03-arquitetura/modelo-de-dados.md), [controle de acesso](03-arquitetura/controle-de-acesso.md), [rotas e API](05-backend/rotas-e-api.md), [painel](05-backend/painel-admin.md), [dados pessoais](03-arquitetura/dados-pessoais.md) |
| Guardar, logar ou mandar para fora dado de cliente | [dados pessoais](03-arquitetura/dados-pessoais.md) |
| Mexer na configuração do Payload ou nos plugins | [Payload](05-backend/payload.md) |
| Mexer em e-mail, foto ou anti-robô | [Resend](06-integracoes/resend.md), [Cloudinary](06-integracoes/cloudinary.md) e o [guia de fotos](guia-fotos.md), [Turnstile](06-integracoes/turnstile.md) |
| Mexer em cache, log, segredo ou cabeçalho | [cache](03-arquitetura/cache.md) e [segurança](03-arquitetura/seguranca.md) |
| Mexer em tela, texto ou componente | [frontend](04-frontend/README.md) |
| Mexer em pacote ou ferramenta | [stack](09-engenharia/stack.md) e [dependências](09-engenharia/dependencias.md) |
| Propor troca de ferramenta ou de arquitetura | [decisões](10-decisoes/README.md), "Propostas (ADR)" |
| Rodar a loja ou preparar a máquina | [desenvolvimento local](08-operacao/desenvolvimento-local.md), [variáveis](08-operacao/ambiente.md), [banco](08-operacao/banco-e-migracoes.md) |
| Escrever ou rodar teste, mexer na CI | [testes](07-qualidade/testes.md) e [guardas](07-qualidade/guardas.md) |
| Dizer "pronto", fazer commit ou push, fechar etapa | [Pronto](07-qualidade/pronto.md) |
| Escrever código | [convenções](09-engenharia/convencoes.md) |
| Fazer commit, push, merge ou PR | [git](09-engenharia/git.md) |
| Escrever ou mudar um doc | [guia de escrita](09-engenharia/documentacao.md) |
| Mudar o `CLAUDE.md`, o `AGENTS.md`, algo em `.claude/` ou instalar plugin, skill ou MCP | [Claude Code](09-engenharia/claude-code.md) |
| Trabalhar na nuvem ou no PC do dono (o que roda onde) | [desenvolvimento local](08-operacao/desenvolvimento-local.md) e [Claude Code](09-engenharia/claude-code.md) |
| Entender uma palavra da casa | [glossário](glossario.md) |

## Estrutura

Cada pasta responde a uma pergunta. Uma pasta só nasce quando há conteúdo real para ela.

| Pasta | Pergunta |
| --- | --- |
| `01-produto/` | O que a loja vende, para quem, com quais regras? |
| `02-planejamento/` | O que fazer agora e o que falta para lançar? |
| `03-arquitetura/` | Como as partes se ligam e por onde passa o dinheiro? |
| `04-frontend/` | Como a loja aparece e fala com o cliente? |
| `05-backend/` | O que o servidor expõe e como o Payload está montado? |
| `06-integracoes/` | Como falamos com cada serviço de fora? |
| `07-qualidade/` | Como provamos que está certo? |
| `08-operacao/` | Como rodar, configurar e manter? |
| `09-engenharia/` | Como escrevemos código e documentação? |
| `10-decisoes/` | Por que é assim e quem decidiu? |
| `historico/` | O que aconteceu antes (só leitura, não é regra) |

## Docs

### Regra

| Doc | Para quê |
| --- | --- |
| [README.md](README.md) | Este índice |
| [glossario.md](glossario.md) | Termos da casa |
| [01-produto/visao.md](01-produto/visao.md) | O que a loja é, para quem, o que nunca faz |
| [01-produto/escopo.md](01-produto/escopo.md) | O que entra na 1ª venda |
| [01-produto/regras-de-negocio.md](01-produto/regras-de-negocio.md) | Números e regras comerciais |
| [01-produto/jornadas.md](01-produto/jornadas.md) | Caminho do cliente e do dono, tela a tela |
| [02-planejamento/roadmap.md](02-planejamento/roadmap.md) | Etapas e estado de cada uma |
| [02-planejamento/pendencias.md](02-planejamento/pendencias.md) | O que falta, por etapa, com ID (só as abertas) |
| [02-planejamento/lancamento.md](02-planejamento/lancamento.md) | Checklist e bloqueios do lançamento |
| [03-arquitetura/visao-geral.md](03-arquitetura/visao-geral.md) | As peças do sistema e como se ligam |
| [03-arquitetura/camadas.md](03-arquitetura/camadas.md) | Onde cada tipo de código mora; o que está fora da regra |
| [03-arquitetura/modelo-de-dados.md](03-arquitetura/modelo-de-dados.md) | Coleções, globais e como se ligam |
| [03-arquitetura/controle-de-acesso.md](03-arquitetura/controle-de-acesso.md) | Quem lê e escreve cada dado |
| [03-arquitetura/dados-pessoais.md](03-arquitetura/dados-pessoais.md) | Que dado pessoal a loja guarda, para quem vai e por quanto tempo (LGPD) |
| [03-arquitetura/fluxos/pedido-e-pagamento.md](03-arquitetura/fluxos/pedido-e-pagamento.md) | Da compra à cobrança e ao pedido |
| [03-arquitetura/fluxos/fila-e-avisos.md](03-arquitetura/fluxos/fila-e-avisos.md) | A fila do pagamento, a conferência periódica e os avisos ao dono |
| [03-arquitetura/fluxos/carrinho.md](03-arquitetura/fluxos/carrinho.md) | Como o carrinho é guardado, mudado e protegido |
| [03-arquitetura/fluxos/frete.md](03-arquitetura/fluxos/frete.md) | Cotação do frete no carrinho, na Entrega e no pagamento |
| [03-arquitetura/fluxos/busca.md](03-arquitetura/fluxos/busca.md) | Como a busca acha produtos |
| [03-arquitetura/cache.md](03-arquitetura/cache.md) | O que fica em cache e quem limpa |
| [03-arquitetura/seguranca.md](03-arquitetura/seguranca.md) | Proteções de hoje e o que falta |
| [04-frontend/README.md](04-frontend/README.md) | Mapa das regras de tela, com os arquivos de referência |
| [04-frontend/marca.md](04-frontend/marca.md) | Identidade visual e o que é proibido |
| [04-frontend/logo.md](04-frontend/logo.md) | Como o logo e o favicon são gerados |
| [04-frontend/design-system.md](04-frontend/design-system.md) | Tokens, camadas, ícones, nomes |
| [04-frontend/componentes.md](04-frontend/componentes.md) | Botão, chip, preço, card, selo, esqueleto |
| [04-frontend/layout.md](04-frontend/layout.md) | Grade, larguras, breakpoints |
| [04-frontend/telas/home.md](04-frontend/telas/home.md) | Página inicial: blocos, hero, vitrine |
| [04-frontend/telas/catalogo-e-busca.md](04-frontend/telas/catalogo-e-busca.md) | `/shop`, `/categoria` e a busca |
| [04-frontend/telas/produto.md](04-frontend/telas/produto.md) | Página de produto |
| [04-frontend/telas/carrinho.md](04-frontend/telas/carrinho.md) | Carrinho e mini-carrinho |
| [04-frontend/telas/checkout.md](04-frontend/telas/checkout.md) | O que vale em todo o checkout: moldura, guarda, resumo, dados entre as telas, foco |
| [04-frontend/telas/checkout-entrega.md](04-frontend/telas/checkout-entrega.md) | Entrega: conta, CEP, endereço e forma de envio |
| [04-frontend/telas/checkout-pagamento.md](04-frontend/telas/checkout-pagamento.md) | Pagamento: Pix, Cartão, recusas, mensagens e prazos da tela |
| [04-frontend/telas/checkout-confirmacao.md](04-frontend/telas/checkout-confirmacao.md) | Confirmação: estados, espera e limpeza do carrinho pago |
| [04-frontend/telas/cabecalho-e-rodape.md](04-frontend/telas/cabecalho-e-rodape.md) | Cabeçalho, menu e rodapé |
| [04-frontend/telas/pedidos.md](04-frontend/telas/pedidos.md) | Entrar, criar conta, Minha conta, Meus pedidos, o pedido e a desistência |
| [04-frontend/telas/paginas-e-erros.md](04-frontend/telas/paginas-e-erros.md) | Páginas do painel, contato, "não encontrada" e erro |
| [04-frontend/acessibilidade.md](04-frontend/acessibilidade.md) | WCAG 2.2 AA |
| [04-frontend/navegadores-antigos.md](04-frontend/navegadores-antigos.md) | O que falha no Safari de antes do 16.4, medido, e a faixa de aviso que falta |
| [04-frontend/formularios.md](04-frontend/formularios.md) | Campos, erros, envio, sem JavaScript |
| [04-frontend/imagens.md](04-frontend/imagens.md) | Estados e fotos |
| [04-frontend/texto.md](04-frontend/texto.md) | Tom e o que bloqueia publicação |
| [05-backend/payload.md](05-backend/payload.md) | Configuração do Payload e dos plugins |
| [05-backend/rotas-e-api.md](05-backend/rotas-e-api.md) | Rotas próprias e endpoints do Payload |
| [05-backend/painel-admin.md](05-backend/painel-admin.md) | O painel do dono |
| [06-integracoes/mercado-pago.md](06-integracoes/mercado-pago.md) | API de Orders, chaves, webhook |
| [06-integracoes/melhor-envio-e-viacep.md](06-integracoes/melhor-envio-e-viacep.md) | Cotação do frete e endereço do CEP |
| [06-integracoes/cloudinary.md](06-integracoes/cloudinary.md) | Fotos: envio, guarda e entrega |
| [06-integracoes/resend.md](06-integracoes/resend.md) | E-mail: qual adaptador cada ambiente usa, falha limpa, a contagem do dia e o aviso ao dono de envio que falhou |
| [06-integracoes/turnstile.md](06-integracoes/turnstile.md) | Anti-robô: pagamento, cadastro, reenvio do código, esqueci a senha e contato |
| [07-qualidade/pronto.md](07-qualidade/pronto.md) | Os 3 níveis de verificação, as revisões e o que fecha uma etapa |
| [07-qualidade/testes.md](07-qualidade/testes.md) | As cinco suítes, banco de teste, simulações, ajudantes e a CI |
| [07-qualidade/guardas.md](07-qualidade/guardas.md) | Travas automáticas: tokens, imports, segredos, ambiente |
| [08-operacao/ambiente.md](08-operacao/ambiente.md) | Toda variável de ambiente e quem a lê |
| [08-operacao/desenvolvimento-local.md](08-operacao/desenvolvimento-local.md) | Requisitos, comandos, portas, cache, nuvem e webhook no dev |
| [08-operacao/banco-e-migracoes.md](08-operacao/banco-e-migracoes.md) | Bancos, ajuste automático do schema e migrações |
| [09-engenharia/stack.md](09-engenharia/stack.md) | Ferramentas, versões e o que não usar |
| [09-engenharia/dependencias.md](09-engenharia/dependencias.md) | Pacotes, idade mínima das versões, override e patch |
| [09-engenharia/convencoes.md](09-engenharia/convencoes.md) | Formatação, nomes, pastas, dinheiro e datas |
| [09-engenharia/git.md](09-engenharia/git.md) | Ramos, caminho até a `main` protegida, commits e o que pede OK do dono |
| [09-engenharia/documentacao.md](09-engenharia/documentacao.md) | Como escrever um doc; os modelos |
| [09-engenharia/claude-code.md](09-engenharia/claude-code.md) | `CLAUDE.md`, `AGENTS.md`, regras por pasta, skills, agentes, `settings.json` e onde roda (Remote Control, nunca worktree) |
| [10-decisoes/README.md](10-decisoes/README.md) | Registro de decisões do dono e propostas em ADR |
| [10-decisoes/adr/](10-decisoes/adr/) | Os ADRs, um por arquivo |

### Fora da estrutura, de propósito

| Doc | Para quê | Por que fica |
| --- | --- | --- |
| [guia-fotos.md](guia-fotos.md) | Guia de fotos para o dono | 4 arquivos de código citam este caminho, um deles na mensagem que o painel mostra para foto pequena (`src/collections/Media.ts`) |
| [prototypes/](prototypes/) | Os 6 protótipos HTML, o desenho de partida (antigo): [como usar](04-frontend/README.md#arquivos-de-referência) | 13 arquivos de código citam o caminho |
| [../src/fonts/FONTES.md](../src/fonts/FONTES.md) | Origem e recorte das fontes | Fica junto das fontes |

### Histórico

Registro do que já aconteceu. Não é regra: em conflito, vale o doc de regra.

| Doc | Para quê |
| --- | --- |
| [historico/](historico/) | Pasta do histórico; o [índice dela](historico/README.md) lista: o que cada etapa fechada construiu (1 a 11), as pendências fechadas, auditoria dos protótipos, desenhos e planos de cada etapa, e o comando do git para ler os diários antigos |
| [historico/superpowers/](historico/superpowers/) | Desenhos e planos das etapas 4 a 11.1, todos já executados |

## Fora desta pasta

| Arquivo | Para quê |
| --- | --- |
| [../README.md](../README.md) | Apresentação do repositório: o que é a loja, como rodar, onde está a documentação |
| [../CLAUDE.md](../CLAUDE.md) e [../AGENTS.md](../AGENTS.md) | Regras do Claude Code e, no `AGENTS.md`, quem faz o quê (agentes, skills e ferramentas); o que cada arquivo tem: [claude-code.md](09-engenharia/claude-code.md) |
| [../.env.example](../.env.example) | Modelo das variáveis de ambiente |
| [../TERCEIROS.md](../TERCEIROS.md) | Aviso de licença do modelo do Payload e onde está o dos outros materiais de fora |
