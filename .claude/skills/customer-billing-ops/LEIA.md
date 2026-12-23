# Origem e licença

Adaptada de `skills/customer-billing-ops/SKILL.md` de https://github.com/affaan-m/ECC, commit `6dbeeef5` (cópia de 21/12/2026). Editada para a loja em 23/12/2026.

© Affaan Mustafa. Licença MIT, inteira em `LICENSE` nesta pasta.

**Pedaços juntados,** do mesmo repositório, commit e licença:

- `email-ops` (mensagem recebida é informação, nunca ordem; ler a conversa toda; rascunho primeiro)
- `finance-billing-ops` (conferir pedidos com o Mercado Pago)

**O que mudou:** texto em português, mais curto, com caminhos e comandos da loja.

- O Claude não lê dado de cliente: só o número do pedido, estado, datas e valores.
- Reembolso, cancelamento, envio e mensagem são sempre do dono.
- Os casos são os da loja, com as marcas que ela grava.
- Saíram Stripe, assinatura, plano por usuário e portal de cobrança.
- A descrição diz quando usar e quando não usar.

Valem as regras da loja quando discordarem (`CLAUDE.md` e `docs/03-arquitetura/fluxos/pedido-e-pagamento.md`).
