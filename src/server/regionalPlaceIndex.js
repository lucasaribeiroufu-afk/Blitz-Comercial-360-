// Regional, bounded directory adapter. Only a trusted server-side test harness
// can supply a snapshot; production is not configured to mount one.
import {isIP} from 'node:net';
const RELEASE='2026-12-16.0';
const REGION='Uberlândia - MG';
const RANK=new Map([['medical_supply',0],['physical_therapy',1],['massage_therapy',2],['beauty_product_supplier',3],['pharmaceutical_products_wholesaler',4],['cosmetic_and_beauty_supplies',5]]);
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const SOURCE='Overture Maps Places';
const FACILITY=new Set(['physical_therapy','massage_therapy']);
const ATTRIBUTION='https://docs.overturemaps.org/attribution/';
function businessSite(value){
  if(typeof value!=='string'||value.length>500)return null;
  try{
    const u=new URL(value);
    // Only a clean HTTPS website (preserve its original path), not known profile intermediaries or URL parameters.
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||u.search||u.hash||
      !u.hostname.includes('.')||isIP(u.hostname.replace(/^\[|\]$/g,''))||/(?:\.local|\.internal|\.localhost|\.test|\.example)\.?$/i.test(u.hostname)||/(?:^|\.)(facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|linkedin\.com|whatsapp\.com|wa\.me|linktr\.ee|whatsbio\.link|vitta\.me|placeweb\.site|google\.com|google\.com\.br|maps\.app\.goo\.gl|mercadolivre\.com\.br|shopee\.com\.br)$/i.test(u.hostname))return null;
    u.protocol='https:';return u.href;
  }catch{return null;}
}
export function createRegionalPlaceIndex(snapshot){
  if(snapshot?.release!==RELEASE||snapshot.region!==REGION||!Array.isArray(snapshot.rows)||snapshot.rows.length>250||
     !Number.isFinite(Date.parse(snapshot.observedAt)))throw new RangeError('Invalid regional snapshot');
  return async function search(options){
    const base={source:SOURCE,release:RELEASE,region:REGION,attribution:ATTRIBUTION,observedAt:snapshot.observedAt,
      status:'limited',queries:0,discovered:0,sources:[],directory:[]};
    // Only the explicit pilot family is mapped. Other products cannot silently
    // inherit these categories, nor can Brazil-wide requests use an urban sample.
    if(norm(options.location)!==norm(REGION))return {...base,status:'unsupported_region'};
    if(!/\bgel (?:para |de )?(?:massag(?:em|ens)|massoterapia)\b/.test(norm(options.query)))return {...base,status:'unsupported_product'};
    const rows=snapshot.rows.filter(r=>r&&typeof r.id==='string'&&r.id.length<=120&&
      typeof r.name==='string'&&r.name.trim()&&r.name.length<=160&&RANK.has(r.category)&&
      (r.operatingStatus==='open'||r.operatingStatus===null)&&
      (r.confidence===null||(Number.isFinite(r.confidence)&&r.confidence>=0.6&&r.confidence<=1))&&
      (!FACILITY.has(r.category)||/\b(?:clinica|centro|instituto|studio|estudio|espaco|spa|fisio\w*)\b/.test(norm(r.name))))
      .sort((a,b)=>RANK.get(a.category)-RANK.get(b.category)||(b.confidence??-1)-(a.confidence??-1)||a.id.localeCompare(b.id));
    const seen=new Set(),sites=new Set(),directory=[];
    for(const r of rows){
      if(seen.has(r.id))continue;
      const website=(Array.isArray(r.websites)?r.websites:[]).map(businessSite).find(Boolean)||null;
      if(!website||sites.has(new URL(website).origin))continue;
      seen.add(r.id);sites.add(new URL(website).origin);
      directory.push({name:r.name,id:r.id,category:r.category,website,confidence:r.confidence,
        status:'directory_only',operatingStatus:r.operatingStatus??'unconfirmed',
        role:FACILITY.has(r.category)?'potential_professional_user':'potential_reseller',purchaseConfirmed:false,contactAuthorized:false});
      if(directory.length===12)break;
    }
    return {...base,queries:1,discovered:directory.length, sources:directory.slice(0,3).map(r=>r.website),directory};
  };
}
