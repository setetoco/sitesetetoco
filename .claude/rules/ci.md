---
paths:
  - '.github/**'
---

# CI

Antes de mudar, ler `docs/07-qualidade/testes.md`, "CI".

- Ação de fora só fixada por SHA, com a versão no comentário.
- Nunca `pull_request` nem `pull_request_target`: código de fora não roda aqui nem chega perto dos segredos.
- Segredo só no `env:` do passo que escreve o arquivo de ambiente, e só no job que precisa.
- Não trocar o nome do job "CI completa": a proteção da `main` depende dele. Job novo do `ci.yml` entra no `needs` dele.
- O log e os artefatos são públicos: nada de segredo neles.
