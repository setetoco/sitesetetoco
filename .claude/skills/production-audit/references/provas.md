# Provas do que roda sozinho e da volta

Para cada linha, anotar o estado: **provado hoje**, **provado antes** (com a data), **só configurado**, **quebrado** ou **faltando**. Só os dois primeiros contam, e o segundo só se nada mudou desde então.

## O que roda sozinho

| O quê                                        | Prova                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Agendador do pagamento (P-1156)              | A hora da última vez que rodou, duas leituras com alguns minutos de diferença                                 |
| Aviso do Mercado Pago chega (P-2411)         | As duas provas abaixo                                                                                         |
| Aviso ao dono por e-mail                     | Um aviso de verdade na caixa de entrada, e não no spam                                                        |
| Monitor de fora (P-2315)                     | Desligar o que ele vigia, com a loja fechada, e ver o alarme chegar                                           |
| Backup (P-1706)                              | Uma recuperação feita num banco à parte, com contagem de linhas igual. Backup que ninguém recuperou não conta |
| Alarme de erro e de subida recusada (P-2310) | Um erro provocado, com a loja fechada, e o alarme recebido                                                    |

**O aviso do Mercado Pago, em duas provas:**

1. A porta está aberta e fechada ao mesmo tempo. Um pedido sem assinatura tem de chegar à loja e ser recusado: **401**, com "Assinatura inválida.". Se vier a página da senha, 403 ou 404, o aviso de verdade também não passa. Se vier 503, falta a chave no servidor.

   ```bash
   curl -sS -m 10 -o - -w '\n%{http_code}\n' -X POST \
     -H 'Content-Type: application/json' -d '{}' \
     'https://<endereço da loja>/api/payments/mercadopago/webhooks?type=order&data.id=teste'
   ```

2. Um aviso de verdade passa: na compra real (P-2431), o histórico do pagamento no painel mostra a origem "Aviso do Mercado Pago". Quem compra e quem olha o painel é o dono.

Trocar o endereço do aviso no Mercado Pago é só do dono: errado, a loja deixa de saber dos pagamentos.

## Voltar à versão anterior

- [ ] A versão anterior está guardada, com nome, e dá para subir em minutos.
- [ ] A volta foi **testada** com a loja fechada, por quem vai fazer isso no dia.
- [ ] A versão anterior funciona com o banco de agora. **O banco não volta junto**, e migração não se desfaz.
- [ ] Uma versão que nem consegue subir também volta sozinha, ou alguém é avisado.
- [ ] Está escrito quem decide voltar e por qual sinal.
- [ ] Pagamento em andamento durante a troca não se perde: o aviso é reenviado e a conferência periódica roda.

## Hospedagem e banco

- [ ] O banco não aceita conexão de qualquer lugar da internet, só o que o plano permite fechar.
- [ ] Se houver Cloudflare na frente, o HTTPS até a loja está no modo rígido.
- [ ] A loja só aceita visita que passe pelo proxy (P-2306).
- [ ] Os planos aguentam o uso: banco acordado o mês inteiro, e-mails por dia, limite de gasto com aviso (P-2319).
- [ ] Dá para saber o que foi mudado no painel, por quem e quando.
- [ ] Os segredos estão num cofre de senhas, e o dono sabe trocar cada um.
