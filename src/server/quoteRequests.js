import { bindQuoteReturn, reviewQuoteReturn, validQuoteBinding, reviewedQuoteReceipt } from './quoteContactGuard.js';
import { quoteIntent, normalizePurchaseHorizon, expandedIntentKeywordPlan, normalizeIntentVocabulary, matchIntentVocabulary } from './quoteIntent.js';
import { METRICS_LIMIT } from './quoteMetrics.js';
import { quoteEnvironment, isProductionRuntime, commercialQuoteOrigin, isCommercialQuote, summarizeCommercialQuotes, buildCommercialQuoteBatch } from './quoteOrigin.js';
import { transferConfig, transferReviewedQuotes } from './quoteTransfer.js';
import { inspectGoogleLeadTest } from './googleLeadTestIntake.js';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { getServerFirestore, radarKey } from './radarStore.js';
import { configureQuotePush, notifyQuoteOwner } from './quotePush.js';
import { requireUser } from './serverAuth.js';
import { makeHandler, SearchError } from './verifiedSearch.js';

const buyerTypes = new Set(['Pessoa física', 'Pessoa jurídica', 'Produtor rural', 'Construtora', 'Responsável por galpão', 'Outra empresa']);
const offerId = /^[a-f0-9-]{36}$/;
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const invalid = message => { throw new SearchError(message, 422); };
const tokenDigest = token => createHash('sha256').update(token).digest('hex');
const revocationCodePattern = /^[a-f0-9]{64}$/;
const revokedResponse = () => ({ok:true, message:'Solicitação processada. Se o código for válido, o retorno foi revogado.'});
const googleTestConfig = () => ({expectedKey:process.env.GOOGLE_LEAD_TEST_KEY,formId:process.env.GOOGLE_LEAD_TEST_FORM_ID,campaignId:process.env.GOOGLE_LEAD_TEST_CAMPAIGN_ID});

export function normalizeQuote(body, offer) {
  const name = text(body.name, 100);
  const city = text(body.city, 100);
  const cep = text(body.cep, 20).replace('-', '');
  const quantity = Number(body.quantity);
  let horizon;
  try { horizon = normalizePurchaseHorizon(body.purchaseHorizon); } catch (error) { invalid(error.message); }
  const channel = body.channel;
  const contact = text(body.contact, 254);
  if (body.consent !== true || !name || !city || !/^\d{8}$/.test(cep) ||
      !Number.isSafeInteger(quantity) || quantity < 1) {
    invalid('Preencha os dados e autorize o retorno sobre este orçamento.');
  }
  let address = contact.toLowerCase();
  if (channel === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) invalid('Informe um e-mail válido.');
  } else if (channel === 'phone' || channel === 'whatsapp') {
    const phone = parsePhoneNumberFromString(contact, { defaultCountry: 'BR', extract: false });
    if (!phone?.isValid() || phone.country !== 'BR') invalid('Informe um telefone brasileiro válido com DDD.');
    address = phone.number;
  } else {
    invalid('Escolha um canal de retorno.');
  }
  if (!offer.active || quantity > offer.stock ||
      (offer.prefixes.length && !offer.prefixes.some(prefix => cep.startsWith(prefix)))) {
    throw new SearchError('O fornecedor não atende este CEP ou esta quantidade no momento.', 409);
  }
  return { name, city, cep, quantity, channel, address, horizon };
}

export function createQuoteHandler({ getDb = getServerFirestore, authenticate = requireUser, notify = notifyQuoteOwner, getGoogleTestConfig = googleTestConfig, getTransferConfig = transferConfig, sendTransfer = transferReviewedQuotes, getQuoteEnvironment = quoteEnvironment, getProductionRuntime = isProductionRuntime } = {}) {
  return async (req, res) => makeHandler(async body => {
    if (req.query?.mode === 'google-lead-test') {
      try { return inspectGoogleLeadTest(body,getGoogleTestConfig()); }
      catch (error) {
        if(error.message==='Test configuration unavailable') throw new SearchError('Webhook de teste indisponível.',503);
        throw new SearchError('Evento de teste rejeitado.',422);
      }
    }
    const { action, id } = body;
    const pushAction = ['push-key', 'push-subscribe', 'push-disable'].includes(action);
    const merchantAction = pushAction || ['list', 'save', 'disable', 'evidence', 'intent-config', 'intent-match', 'contact-status', 'contact-revoke', 'metrics', 'evidence-batch', 'evidence-transfer'].includes(action);
    const owner = merchantAction ? await authenticate(req) : null;
    // Explicit server scope; never trust a body-provided environment. The Google
    // test-only path above is independent and does not touch storage.
    const protectiveRevocation = ['buyer-revoke','contact-revoke'].includes(action) && getProductionRuntime() === true;
    if (getQuoteEnvironment() !== 'commercial' && !protectiveRevocation) throw new SearchError('Orçamentos comerciais indisponíveis neste ambiente.',503);
    const db = getDb();
    if (!db) throw new SearchError('A captação de orçamentos está indisponível.', 503);
    if (pushAction) return configureQuotePush(db, owner, body);
    if (action === 'buyer-revoke') {
      const code = body.revocationCode;
      if(typeof code!=='string'||!revocationCodePattern.test(code)) invalid('Informe o código de revogação de 64 caracteres.');
      const tokenRef = db.collection('_blitzQuoteRevocationTokens').doc(tokenDigest(code));
      return db.runTransaction(async tx => {
        const token=(await tx.get(tokenRef)).data();
        if(token?.version!==1||token.usedAt||typeof token.owner!=='string'||!token.owner||token.owner.includes('/')||
          !/^quote-[a-f0-9]{64}$/.test(token.contactId)||!revocationCodePattern.test(token.addressKey)) return revokedResponse();
        const ref=db.collection('users').doc(token.owner).collection('contacts').doc(token.contactId);
        const suppression=db.collection('_blitzQuoteSuppression').doc(token.addressKey);
        const [snapshot,prior]=await Promise.all([tx.get(ref),tx.get(suppression)]);
        const record=snapshot.data();
        const matches=record?.quoteEvidence?.source==='first_party_quote'&&validQuoteBinding(record.quoteReturnBinding)&&record.quoteReturnBinding.addressKey===token.addressKey;
        const revokedAt=new Date().toISOString();
        if(matches&&!record.quoteReturnRevokedAt) tx.update(ref,{quoteReturnRevokedAt:revokedAt});
        if(!prior.exists) tx.set(suppression,{version:1,revokedAt});
        tx.update(tokenRef,{usedAt:revokedAt});
        return revokedResponse();
      });
    }
    if (action === 'contact-status' || action === 'contact-revoke') {
      if (typeof body.contactId !== 'string' || !/^quote-[a-f0-9]{64}$/.test(body.contactId)) invalid('Selecione um pedido de orçamento.');
      if (action === 'contact-revoke' && body.confirmed !== true) invalid('Confirme a revogação solicitada.');
      const ref = db.collection('users').doc(owner).collection('contacts').doc(body.contactId);
      return db.runTransaction(async tx => {
        const record = (await tx.get(ref)).data();
        if (record?.quoteEvidence?.source !== 'first_party_quote' || record.quoteEvidence.version !== 1) throw new SearchError('Pedido não encontrado.',404);
        const binding = record.quoteReturnBinding;
        const suppression = validQuoteBinding(binding) ? db.collection('_blitzQuoteSuppression').doc(binding.addressKey) : null;
        const prior = suppression ? (await tx.get(suppression)).data() : null;
        if (action === 'contact-status') return isCommercialQuote(record) ? reviewQuoteReturn(record,{owner,channel:body.channel,suppressed:!!prior}) : {state:'unverified',externalExecution:false,contactAuthorized:false};
        const revokedAt = record.quoteReturnRevokedAt || new Date().toISOString();
        if (!record.quoteReturnRevokedAt) tx.update(ref,{quoteReturnRevokedAt:revokedAt});
        if (suppression && !prior) tx.set(suppression,{version:1,revokedAt});
        return {state:'revoked',suppressionRecorded:!!suppression,externalExecution:false,contactAuthorized:false};
      });
    }
    if (action === 'metrics') {
      const snapshot=await db.collection('users').doc(owner).collection('contacts')
        .where('quoteEvidence.source','==','first_party_quote').limit(METRICS_LIMIT+1).get();
      return {metrics:summarizeCommercialQuotes(snapshot.docs.slice(0,METRICS_LIMIT).map(doc=>doc.data()),{truncated:snapshot.docs.length>METRICS_LIMIT})};
    }
    if(action==='evidence-batch'||action==='evidence-transfer'){
      const ids=body.contactIds;
      if(body.reviewed!==true||!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(id=>typeof id!=='string'||!/^quote-[a-f0-9]{64}$/.test(id))||new Set(ids).size!==ids.length)invalid('Selecione de 1 a 100 pedidos distintos e confirme a revisão.');
      const collection=db.collection('users').doc(owner).collection('contacts');
      const snapshots=await Promise.all(ids.map(id=>collection.doc(id).get()));
      let receipts;
      try{receipts=buildCommercialQuoteBatch(snapshots.map(snapshot=>snapshot.data()));}
      catch{throw new SearchError('Lote indisponível: pedido inválido, vencido ou não pertencente à conta.',404);}
      if(action==='evidence-batch')return {receipts};
      let config;
      try{config=getTransferConfig(owner);}catch{throw new SearchError('Transferência privada ainda não configurada para esta conta.',503);}
      try{return await sendTransfer(receipts,config);}catch{throw new SearchError('Recebimento não confirmado. É seguro repetir o lote revisado.',502);}
    }
    if (action === 'evidence') {
      if (body.reviewed !== true || typeof body.contactId !== 'string' || !/^quote-[a-f0-9]{64}$/.test(body.contactId)) invalid('Selecione explicitamente um pedido para revisão.');
      const snapshot = await db.collection('users').doc(owner).collection('contacts').doc(body.contactId).get();
      const record = snapshot.data();
      const e = record?.quoteEvidence;
      if (!isCommercialQuote(record) || !e || e.version !== 1 || e.source !== 'first_party_quote') throw new SearchError('Evidência de orçamento indisponível.', 404);
      // Strict projection: no contact, precise address, owner, offer ID or original CRM notes.
      return {receipt: reviewedQuoteReceipt(e)};
    }
    const offers = db.collection('_blitzQuoteOffers');
    const offerRef = id && offerId.test(id) ? offers.doc(id) : null;
    if (action === 'list') {
      const snapshot = await offers.where('owner', '==', owner).limit(100).get();
      return { offers: snapshot.docs.map(doc => {
        const data = doc.data();
        try { return { id: doc.id, ...data, intentPlan: expandedIntentKeywordPlan(data.product, data.intentVocabulary) }; }
        catch { return { id: doc.id, ...data, intentPlanError: true }; }
      }) };
    }
    if (action === 'save') {
      const product = text(body.product, 120);
      const seller = text(body.seller, 100);
      const stock = Number(body.stock);
      const prefixes = [...new Set(text(body.prefixes, 500).split(/[\s,]+/).filter(Boolean))];
      if (!product || !seller || !Number.isSafeInteger(stock) || stock < 0 ||
          prefixes.some(prefix => !/^\d{2,8}$/.test(prefix)) || (id && !offerRef)) {
        invalid('Informe produto, fornecedor, estoque inteiro e prefixos de CEP válidos.');
      }
      const ref = offerRef || offers.doc(randomUUID());
      await db.runTransaction(async tx => {
        const previous = offerRef ? (await tx.get(ref)).data() : null;
        if (offerRef && previous?.owner !== owner) {
          throw new SearchError('Oferta não encontrada.', 404);
        }
        if (!offerRef) {
          const existing = await tx.get(offers.where('owner', '==', owner).limit(100));
          if (existing.size >= 100) invalid('Limite de 100 ofertas atingido.');
        }
        tx.set(ref, { owner, product, seller, stock, prefixes, active: true, ...(previous?.product === product && previous.intentVocabulary ? {intentVocabulary:previous.intentVocabulary} : {}) });
      });
      return { id: ref.id };
    }
    if (!offerRef) throw new SearchError('Oferta não encontrada.', 404);
    if (action === 'intent-config') {
      if (body.reviewed !== true) invalid('Confirme a revisão dos termos de produto.');
      if (!Array.isArray(body.aliases) || !Array.isArray(body.exclusions)) invalid('Informe listas de sinônimos e exclusões.');
      await db.runTransaction(async tx => {
        const offer = (await tx.get(offerRef)).data();
        if (offer?.owner !== owner) throw new SearchError('Oferta não encontrada.', 404);
        let vocabulary;
        try { vocabulary = normalizeIntentVocabulary(offer.product, body.aliases, body.exclusions); }
        catch (error) { invalid(error.message); }
        tx.update(offerRef, {intentVocabulary: vocabulary});
      });
      return {ok:true};
    }
    if (action === 'intent-match') {
      const offer = (await offerRef.get()).data();
      if (offer?.owner !== owner) throw new SearchError('Oferta não encontrada.', 404);
      if (!offer.active || offer.stock < 1) return {status:'unavailable',basis:'inactive_or_no_stock',externalExecution:false,identityAvailable:false};
      try { return matchIntentVocabulary(offer.product,offer.intentVocabulary,body.query); }
      catch (error) { invalid(error.message); }
    }
    if (action === 'disable') {
      await db.runTransaction(async tx => {
        if ((await tx.get(offerRef)).data()?.owner !== owner) throw new SearchError('Oferta não encontrada.', 404);
        tx.update(offerRef, { active: false });
      });
      return { ok: true };
    }
    if (action === 'read') {
      const offer = (await offerRef.get()).data();
      if (!offer?.active || offer.stock < 1) throw new SearchError('Oferta indisponível.', 404);
      return { product: offer.product, seller: offer.seller };
    }
    if (action !== 'request') invalid('Ação inválida.');

    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const counter = db.collection('_blitzQuoteLimits').doc(id);
    const recipient = await db.runTransaction(async tx => {
      const offer = (await tx.get(offerRef)).data();
      if (!offer?.active) throw new SearchError('Oferta indisponível.', 404);
      const quote = normalizeQuote(body, offer);
      const { name, city, cep, quantity, channel, address, horizon } = quote;
      const key = radarKey([id, day, address, cep, quantity]);
      const contact = db.collection('users').doc(offer.owner).collection('contacts').doc('quote-' + key);
      const binding=bindQuoteReturn(offer.owner,channel,address,new Date(now).toISOString());
      const suppression=db.collection('_blitzQuoteSuppression').doc(binding.addressKey);
      const [existing, usage, blocked] = await Promise.all([tx.get(contact), tx.get(counter),tx.get(suppression)]);
      if (existing.exists) return;
      const used = usage.data()?.day === day ? usage.data().count : 0;
      if (used >= 60) throw new SearchError('Limite diário desta oferta atingido. Tente novamente amanhã.', 429);
      tx.set(counter, { day, count: used + 1 });
      const entityType = body.buyerType === 'Pessoa física' ? 'pf' : body.buyerType === 'Pessoa jurídica' ? 'pj' : 'unknown';
      tx.set(contact, {
        name, location: `${city} · CEP ${cep}`,
        phone: channel === 'email' ? '' : address,
        ...(channel === 'email' ? { email: address } : {}),
        ...(channel === 'whatsapp' ? { whatsapp: address } : {}),
        profileUrl: '', platform: 'website', status: 'new', category: 'Pedido de orçamento',
        matchedProduct: offer.product,
        quoteIntent: quoteIntent({ horizon, channel, requestedAt: new Date(now).toISOString() }),
        quoteReturnBinding: binding,
        ...(blocked.exists ? {quoteReturnRevokedAt: new Date(now).toISOString()} : {}),
        ...(entityType !== 'unknown' ? { entityType } : {}),
        quoteOrigin: commercialQuoteOrigin(),
        quoteEvidence: {version:1,source:'first_party_quote',sourceKey:randomBytes(32).toString('hex'),product:offer.product,quantity,requestedAt:new Date(now).toISOString(),entityType,entityTypeBasis:entityType==='unknown'?'unconfirmed':'self_declared'},
        ...(buyerTypes.has(body.buyerType) ? { role: body.buyerType } : {}),
        notes: blocked.exists ? `Solicitou orçamento de ${quantity} unidade(s) de ${offer.product}. Retorno suprimido por revogação anterior.` : `Solicitou orçamento de ${quantity} unidade(s) de ${offer.product}. Autorizou retorno por ${channel === 'email' ? 'e-mail' : channel === 'phone' ? 'telefone' : 'WhatsApp'} exclusivamente sobre este pedido.`,
        createdAt: now, updatedAt: now,
      });
      const revocationCode=randomBytes(32).toString('hex');
      tx.set(db.collection('_blitzQuoteRevocationTokens').doc(tokenDigest(revocationCode)),{version:1,owner:offer.owner,contactId:'quote-'+key,addressKey:binding.addressKey,createdAt:new Date(now).toISOString()});
      return {owner:offer.owner,revocationCode};
    });
    if (recipient) {
      try { await notify(db, recipient.owner); }
      catch { console.warn("Não foi possível enviar o alerta de orçamento."); }
    }
    return { ok: true, ...(recipient ? {revocationCode:recipient.revocationCode} : {}) };
  })(req, res);
}



