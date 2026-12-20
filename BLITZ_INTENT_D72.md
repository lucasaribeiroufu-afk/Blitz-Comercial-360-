# D72 — revogação direta + isolamento de testes Google Ads
- Preserva o recibo Sherlock v1 e os provedores anteriores. Não altera Sherlock nem o organograma.
- Novos pedidos: código aleatório de 256 bits, entregue somente na primeira resposta; índice privado por SHA-256, sem código em texto no banco. Revogação pública independente de oferta ativa, transacional e idempotente; resposta neutra a código desconhecido; supressão por fornecedor e contato. Pedidos anteriores não recebem código retroativamente. Operador mantém revogação manual.
- Formulário público mostra código apenas na tela, não na URL nem storage. Perda do código: solicitar revogação ao fornecedor. Política de expiração/retenção e validação real ainda pendentes.
- Cards/tabela genéricos e CSV excluem ações/exportação de dados de pedidos; área de orçamentos conserva revisão e recibo desidentificado. Não é garantia de proteção transversal dos outros módulos.
- POST /api/quote-requests?mode=google-lead-test aceita apenas amostra autenticada, mapeada a IDs, is_test === true. Configurar via Vercel, sem compartilhar valores: GOOGLE_LEAD_TEST_KEY, GOOGLE_LEAD_TEST_FORM_ID, GOOGLE_LEAD_TEST_CAMPAIGN_ID. Sem configuração: 503. Rejeição: 422. Nenhuma gravação, pagamento, anúncio ou envio.
- Referência oficial: https://developers.google.com/google-ads/webhook/docs/testing
- Testes de integração sintéticos: revogação, replay, ausência de segredo no armazenamento, supressão futura, isolamento webhook. Validação externa Google Ads pendente.
- Instagram oficial @consultoriaagrovet e demais APIs sociais adiadas; WhatsApp não envia. Nenhuma tentativa de identificar pesquisador anônimo.
