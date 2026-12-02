import {plan,planSectors,SECTOR_EXAMPLES} from './planner.mjs';
export const PET_EXPANSION={
 product:['shampoo para cachorro','shampoo pet','shampoo canino','shampoo para banho e tosa','shampoo pet atacado','fornecedor de shampoo pet'],
 problem:['shampoo para cachorro não rende','shampoo pet com cheiro fraco'],
 need:['qual shampoo para cachorro comprar','indicação de shampoo para cachorro'],
 alternative:['shampoo pet concentrado','shampoo para banho profissional'],
 application:['banho e tosa','pet shop','distribuidora de produtos pet'],
 dissatisfaction:['shampoo pet muito caro','shampoo para cachorro não limpa']
};
export const POOL_EXPANSION={
 product:['sulfato de alumínio','sulfato de alumínio piscina','decantador para piscina','floculante para piscina'],
 problem:['água turva piscina','piscina não decanta'],
 need:['comprar sulfato de alumínio','cotação sulfato de alumínio','onde comprar decantador piscina'],
 alternative:['clarificante para piscina'],
 application:['tratamento de água de piscina','manutenção de piscinas'],
 dissatisfaction:['decantador piscina não funciona']
};
export const LIQUID_IRON_FREE_EXPANSION={
 product:['sulfato de alumínio líquido isento de ferro','sulfato de alumínio líquido sem ferro','sulfato de alumínio líquido ferro isento','sulfato de alumínio líquido não férrico'],
 need:['cotação sulfato de alumínio líquido isento de ferro','aquisição sulfato de alumínio líquido sem ferro','fornecimento sulfato de alumínio líquido isento de ferro'],
 application:['sulfato de alumínio líquido isento de ferro tratamento de água','sulfato de alumínio líquido isento de ferro efluentes industriais','sulfato de alumínio líquido isento de ferro piscinas','sulfato de alumínio líquido isento de ferro estação de tratamento'],
 alternative:['coagulante líquido à base de sulfato de alumínio isento de ferro']
};
export function adaptivePlan({product,region='',mode='auto',expansion,sectors,maxQueries=28}) {
 if(!['auto','directed','expanded','exploratory'].includes(mode)) throw new Error('Unknown mode');
 const pet=/shampoo.*(cachorr|canin|pet)|(cachorr|canin|pet).*shampoo/i.test(product||'');
 const pool=/sulfato.*alum[ií]nio/i.test(product||'');
 const ironFree=pool && /l[ií]quid/i.test(product||'') && /(?:isento|sem|n[aã]o f[eé]rrico|ferro isento)/i.test(product||'');
 const floor=/antiderrap|piso.*aderência/i.test(product||'');
 const selected=mode==='auto'?(floor?'expanded':'directed'):mode;
 const base=expansion??(pet?PET_EXPANSION:ironFree?LIQUID_IRON_FREE_EXPANSION:pool?POOL_EXPANSION:{});
 const useSectors=sectors??(floor?SECTOR_EXAMPLES:null);
 const queries=selected!=='directed'&&useSectors?planSectors({product,region,expansions:useSectors,maxQueries}):plan({product,region,expansion:base,maxQueries});
 return {mode:selected,queries,expansionPending:!expansion&&!pet&&!floor&&!pool,scope:pet?'pet':floor?'floor_safety':ironFree?'iron_free_liquid_water_treatment':pool?'pool_treatment':'generic',channels:['public_web','youtube_public','authorized_meta','authorized_inbound'],requiresEvidence:true};
}
// Only send identified business opportunities or voluntary inbound contacts.
export function handoff(event){
 if(!event?.id||!event.product||!event.evidenceUrl||!event.observedAt) throw new Error('Evidence required');
 if(!['public_business','voluntary_inbound'].includes(event.contactBasis)) throw new Error('Unsupported contact basis');
 if(!/^https:\/\//i.test(event.evidenceUrl)) throw new Error('HTTPS evidence required');
 if(event.intent!=='explicit_purchase'&&event.intent!=='solution_request') throw new Error('Insufficient intent');
 if(event.contactBasis==='public_business'&&!event.businessName&&!event.cnpj&&!event.businessWebsite) throw new Error('Business identifier required');
 if(event.contactBasis==='voluntary_inbound'&&!event.authorizedChannelRef) throw new Error('Authorized channel required');
 return {version:1,id:event.id,product:event.product,region:event.region,evidenceUrl:event.evidenceUrl,observedAt:event.observedAt,intent:event.intent,contactBasis:event.contactBasis,...(event.contactBasis==='public_business'?{businessName:event.businessName,cnpj:event.cnpj,businessWebsite:event.businessWebsite}:{authorizedChannelRef:event.authorizedChannelRef})};
}
