import {normalize} from '../src/server/verifiedSearch.js';
// Application hypotheses, never a claim that a company buys the requested product.
const families=[
 [/gel (?:para )?massag(?:em|ens)|gel (?:para )?massoterapia/,['clinica de fisioterapia','clinica de estetica','massoterapia','massagem terapeutica','distribuidora de produtos de fisioterapia']],
 [/sulfato de aluminio|policlorureto de aluminio|hipoclorito de sodio/,['estacao de tratamento de agua','estacao de tratamento de efluentes','tratamento de esgoto','tratamento de agua','tratamento de efluentes','saneamento basico']],
 [/antiderrapante/,['sala de ordenha','compost barn','frigorifico','granja de suinos','seguranca do trabalho']],
 [/tinta termica|tinta termorrefletiva|tinta impermeabilizante/,['impermeabilizacao de telhados','coberturas industriais','galpoes industriais','manutencao predial']],
 [/shampoo pet|shampoo para cachorro/,['banho e tosa','pet shop','estetica animal']],
 [/bomba hidraulica/,['manutencao hidraulica industrial','sistemas hidraulicos','locacao de equipamentos']]
];
export function applicationTerms(input){
 if(input.audience==='b2c')return [];
 const q=normalize(input.query);
 return families.find(([pattern])=>pattern.test(q))?.[1]||[];
}
export function applicationEvidence(text,input){
 const normalized=' '+normalize(text)+' ';
 return applicationTerms(input).find(term=>normalized.includes(' '+term+' '))||null;
}
export function applicationQueries(input){
 const terms=applicationTerms(input);
 const region=input.location==='Brasil'?'':input.location;
 return terms.map(term=>({purpose:'potential_consumer',applicationTerm:term,query:['"'+term+'"',region,'(empresa OR operadora OR unidade OR industria)'].filter(Boolean).join(' ')}));
}
