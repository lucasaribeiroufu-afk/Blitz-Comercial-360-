// Sector discovery hypotheses, never evidence of an actual buyer.
export const MARKETS = [
 ['bioenergy','("usina de açúcar" OR "usina de etanol" OR "etanol de milho" OR "biogás")'],
 ['grain','("produtor de grãos" OR cerealista OR cooperativa OR armazém)'],
 ['animal_production','("granja de suínos" OR "granja de frangos" OR "fazenda leiteira" OR haras OR confinamento)'],
 ['food','(frigorífico OR laticínio OR abatedouro OR "indústria alimentícia")'],
 ['chemical','("indústria química" OR distribuidor OR importador OR "matéria prima")'],
 ['health','(hospital OR clínica OR laboratório OR "hospital veterinário")'],
 ['water','(saneamento OR "tratamento de água" OR "tratamento de efluentes")'],
 ['construction','(construtora OR empreiteira OR "materiais de construção")'],
 ['public','(prefeitura OR autarquia OR secretaria OR "fundo social" OR "órgão público")'],
 ['industrial','(indústria OR fábrica OR mineração OR logística)'],
 ['commerce','(atacadista OR varejista OR distribuidor)']
];
export function marketDemandQueries(input){
 if(input.audience==='b2c')return [];
 const product=String(input.query||'').trim().replace(/["\\]/g,' ').slice(0,180);
 if(!product)return [];
 const region=input.location==='Brasil'?'':String(input.location||'').replace(/["\\]/g,' ').slice(0,100);
 const waterChemical=/sulfato\s+de\s+alum[ií]nio/i.test(product);
 // Broaden only discovery for a recognized chemical family, not qualification.
 const discoveryProduct=waterChemical?'("sulfato de alumínio" OR "sulfato aluminico" OR "aluminium sulfate" OR "aluminum sulfate")':`"${product}"`;
 const priority=waterChemical?['water','public','chemical','industrial','commerce']: [];
 const ordered=[...MARKETS].sort((a,b)=>(priority.includes(a[0])?priority.indexOf(a[0]):priority.length)-(priority.includes(b[0])?priority.indexOf(b[0]):priority.length));
 return ordered.map(([sector,terms])=>({purpose:'market_'+sector,sector,query:[discoveryProduct,region,terms,'("cotação" OR "aquisição" OR "compras" OR "licitação" OR "orçamento")'].filter(Boolean).join(' '),evidenceRequired:true}));
}
