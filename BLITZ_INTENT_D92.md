# D92 — Preflight de homologação Firebase (metadados)

- Candidato isolado: `blitz-quote-staging`. Nunca apontar ao projeto de produção.
- Projeto dedicado Spark, sem conta de faturamento vinculada, um único banco `(default)` Native/Standard, sem PITR. Campos ausentes ou divergentes bloqueiam o preflight; não flexibilizar sem conferir a resposta oficial.
- CI executa exclusivamente fixtures HTTP em memória, sem credenciais/serviços externos. O comando local `node --test ci/d92-staging-preflight.test.mjs` também não acessa a rede.
- Execução cloud futura: somente após autorização para criar o projeto, confirmação da edição/região/custo, e acesso temporário somente leitura via fluxo autorizado. Definir `D92_READ_ONLY=BLITZ-STAGING-METADATA-ONLY`, `D92_FIREBASE_PROJECT=blitz-quote-staging` e injetar `D92_CLOUD_OAUTH_TOKEN` de modo seguro, sem console, arquivo, commit ou chat. Não usar credencial de serviço de produção. Não solicitar privilégios amplos para contornar erros. Executar `node ci/d92-staging-preflight.mjs` apenas nesse contexto.
- O script realiza exclusivamente GET de billingInfo e listagem de bancos. Zero leitura/escrita de documentos, zero deploy. Em caso de erro, parar. Saída agregada não contém token, conta de faturamento ou corpo de erro.
- Sucesso de metadata não comprova Auth, Firestore Rules, isolamento de documentos/clientes, nem prontidão comercial. Posterior aceitação real precisa de contas e registros sintéticos, regras restritivas, reversão e aprovação separada. Não transportar dados reais.
- Branch D90 preserva bloqueio de deploy Vercel raiz e worker. Não fazer merge, deploy, ou alterar ambientes existentes.
