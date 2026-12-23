---
name: pronto
description: Nível 3 do Pronto. Usar uma vez, no PC do dono, antes do push ou, em ramo feito na nuvem, antes da `main`. Roda a bateria completa e as revisões. Não usar a cada mudança.
disable-model-invocation: true
---

# /pronto (nível 3)

Regras completas: `docs/07-qualidade/pronto.md`. Só no PC do dono: precisa do banco de teste, das chaves de teste e da internet. Na nuvem, parar e avisar. Ramo que só muda documento dispensa esta bateria (D-0073), não as revisões: elas podem rodar na nuvem, antes da `main`.

1. Conferir as portas 3000 e 3999 livres (`ss -ltnp`). O `pnpm dev` do dono só para com o OK dele.
2. Rodar `pnpm check:full`. Ele vai do mais barato ao mais caro e para na 1ª falha: lint, tsc, knip, format, contraste, `test:int`, `test:net`, `test:e2e`, `test:sandbox`, `test:perf`.
3. Falhou: rodar só o que falhou até passar; no fim, `pnpm check:full` inteiro de novo.
4. Revisões, depois da bateria verde:
   - Sempre: o agente `revisor`, só no diff do ramo (`git diff <base>...HEAD`, base em `git config branch.<ramo>.base`; sem ela, `origin/main`).
   - Dinheiro ou segurança: também `/code-review`, `/security-review` e o especialista do risco.
   - Pagamento: também `/mp-review`, se o plugin do Mercado Pago estiver instalado.
5. Achado de segurança, ou que muda dinheiro ou texto para a cliente: vai ao dono antes de corrigir. Os outros Critical e Important: corrigir e voltar ao passo 2.
6. Telas tocadas: screenshots em 1440 e 320 px.

Responder com o tempo e o resultado de cada passo e os achados das revisões. Push só com o OK do dono; a `main` ainda espera a "CI completa" verde (`docs/09-engenharia/git.md`).
