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

// Approved product vocabulary, not inferred chemical/technical equivalence.
const purchasePrefixes = ['comprar ', 'preço ', 'orçamento ', 'fornecedor de ', 'onde comprar '];
function normalizedTerm(value) {
  return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
}
function termList(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) throw new RangeError('Informe até 8 expressões por lista.');
  const entries = new Map();
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 100 ||
        !/^[\p{L}\p{N} .,/()%-]+$/u.test(raw) || !/\p{L}/u.test(raw)) {
      throw new RangeError('Expressão de produto inválida.');
    }
    const cleaned=raw.trim().replace(/\s+/g,' ');
    entries.set(normalizedTerm(cleaned),cleaned);
  }
  return [...entries.values()];
}
function excluded(query, negative) {
  // Preserve numbers, punctuation and units; only match whole phrases.
  const escape = s => s.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&');
  return negative.some(term => new RegExp('(?<![\\p{L}\\p{N}])'+escape(normalizedTerm(term))+'(?![\\p{L}\\p{N}])','u').test(query));
}
export function normalizeIntentVocabulary(product, aliases, exclusions) {
  if(typeof product !== 'string' || !product.trim() || product.length > 120) throw new RangeError('Produto inválido.');
  const base = normalizedTerm(product);
  const approvedAliases = termList(aliases).filter(term=>normalizedTerm(term)!==base);
  const excludedTerms = termList(exclusions);
  if ([base,...approvedAliases.map(normalizedTerm)].some(term=>excluded(term,excludedTerms))) {
    throw new RangeError('Um termo excluído conflita com o produto ou um sinônimo aprovado.');
  }
  return {version:1,approvedAliases,excludedTerms};
}
export function matchIntentVocabulary(product, vocabulary, query) {
  const config=normalizeIntentVocabulary(product,vocabulary?.approvedAliases,vocabulary?.excludedTerms);
  if(typeof query !== 'string' || !query.trim() || query.length > 180) throw new RangeError('Informe uma expressão de produto válida.');
  const term=normalizedTerm(query);
  const result={status:'no_match',basis:'unrecognized',externalExecution:false,identityAvailable:false};
  if(excluded(term,config.excludedTerms)) return {...result,status:'excluded',basis:'operator_exclusion'};
  const prefixes=purchasePrefixes.map(normalizedTerm);
  const candidate=[term,...prefixes.filter(prefix=>term.startsWith(prefix+' ')).map(prefix=>term.slice(prefix.length+1))];
  if(candidate.includes(normalizedTerm(product)))return {...result,status:'match',basis:'canonical_product'};
  if(config.approvedAliases.some(alias=>candidate.includes(normalizedTerm(alias))))return {...result,status:'match',basis:'operator_approved_alias'};
  return result;
}
export function expandedIntentKeywordPlan(product, vocabulary) {
  const config=normalizeIntentVocabulary(product,vocabulary?.approvedAliases,vocabulary?.excludedTerms);
  const base=intentKeywordPlan(product);
  const terms=[...new Set([base.product,...config.approvedAliases].flatMap(term=>purchasePrefixes.map(prefix=>prefix+term)))];
  return {...base,terms,excludedTerms:config.excludedTerms,approvedAliases:config.approvedAliases};
}
