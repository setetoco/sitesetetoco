# Ligar um serviço de fora novo

Copiar o jeito dos que já funcionam: `src/lib/shipping/melhorEnvio.ts`, `src/lib/shipping/viaCep.ts`, `src/lib/turnstile.ts` e `src/payments/mercadopago/client.ts`.

- [ ] **OK do dono** para o serviço, para o pacote (se houver) e para o custo. Preço e limite conferidos na fonte pela `research-ops`.
- [ ] **Documentação da versão atual** lida antes de escrever (Context7 ou a página oficial).
- [ ] **Chave só no servidor.** Exigida na subida da loja no ar (`src/lib/startup/readyToServe.ts`), com o nome no `.env.example` e em `docs/08-operacao/ambiente.md`. Nunca o valor.
- [ ] **Teste que segue os imports** e prova que a chave não chega ao navegador. Modelos: `tests/int/shipping-secrets.int.spec.ts` e `tests/int/client-imports.int.spec.ts`.
- [ ] **Tempo limite** em toda chamada. Sem resposta é um caso previsto, com o que a tela mostra.
- [ ] **Resposta conferida** antes de usar. Formato inesperado é erro.
- [ ] **Erro limpo no registro:** `safeErrorFields`, de `src/lib/safeErrorFields.ts`. Nunca o erro inteiro, o corpo nem dado da cliente.
- [ ] **Escrita sem resposta:** a seção 4 da skill.
- [ ] **Navegador fala com o serviço?** Liberar só o endereço exato em `src/lib/csp.ts`, e testar com a CSP bloqueando.
- [ ] **Dado que sai da loja:** uma linha na tabela "Para fora da loja" de `docs/03-arquitetura/dados-pessoais.md`. O nome do produto pode revelar a religião de quem compra: mandar o mínimo.
- [ ] **Testes:** servidor falso para o dia a dia (como o `tests/helpers/fakeShipping.ts`) e um `test:net` com o serviço de verdade, na conta de teste.
- [ ] **Documentos:** um arquivo em `docs/06-integracoes/` e as linhas em `docs/09-engenharia/stack.md` e, se houver pacote, em `docs/09-engenharia/dependencias.md`.
- [ ] **Segurança:** `/code-review` e `/security-review` antes do commit.
