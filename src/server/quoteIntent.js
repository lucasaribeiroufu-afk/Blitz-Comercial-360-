// First-party intent only. No lookup, ad execution, identification or message delivery.
const urgency = new Map([
  ['immediate', 'high'], ['within_7_days', 'high'],
  ['within_30_days', 'medium'], ['researching', 'low'], ['unspecified', 'unclassified']
]);
export function normalizePurchaseHorizon(value) {
  if (value === undefined || value === '') return 'unspecified';
  if (typeof value !== 'string' || !urgency.has(value)) throw new RangeError('Prazo de compra inválido.');
  return value;
}
export function quoteIntent({ horizon, channel, requestedAt }) {
  const normalized = normalizePurchaseHorizon(horizon);
  if (!['email','phone','whatsapp'].includes(channel) || typeof requestedAt !== 'string' ||
      !Number.isFinite(Date.parse(requestedAt))) throw new RangeError('Dados de pedido inválidos.');
  return {
    version: 1, stage: 'quote_requested', horizon: normalized,
    priority: urgency.get(normalized), basis: normalized === 'unspecified' ? 'not_declared' : 'buyer_declared',
    requestedAt, contactPermission: { channel, scope: 'this_quote_only', capturedAt: requestedAt },
    externalExecution: false, purchaseConfirmed: false
  };
}
export function intentKeywordPlan(product) {
  if (typeof product !== 'string' || !product.trim() || product.length > 120) throw new RangeError('Produto inválido.');
  const p = product.trim().replace(/\s+/g,' ');
  return { status: 'plan_only', product: p, terms: [...new Set([
    'comprar '+p, 'preço '+p, 'orçamento '+p, 'fornecedor de '+p, 'onde comprar '+p
  ])], externalExecution: false, identityAvailable: false };
}
