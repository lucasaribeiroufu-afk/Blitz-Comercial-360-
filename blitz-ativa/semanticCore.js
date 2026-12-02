import {normalize} from '../src/server/verifiedSearch.js';
// Conservative lexical product families, independent of any product document library.
// Unknown families retain the full query; no generic single-word broadening.
const families=[
 ['sulfato de aluminio',/\bsulfato de aluminio\b/],
 ['tinta termica',/\btinta termica\b/],
 ['tinta termorrefletiva',/\btinta termorrefletiva\b/],
 ['tinta impermeabilizante',/\btinta impermeabilizante\b/],
 ['revestimento antiderrapante',/\brevestimento antiderrapante\b/],
 ['piso antiderrapante',/\bpiso antiderrapante\b/],
 ['shampoo pet',/\bshampoo pet\b/],
 ['shampoo para cachorro',/\bshampoo para cachorro\b/],
 ['iodo',/^iodo(?:\s+\d+|\s+solucao|\s+liquido)/],
 ['bomba hidraulica',/\bbomba hidraulica\b/],
 ['quaternario de amonio',/\bquaternario de amonio\b/],
 ['hipoclorito de sodio',/\bhipoclorito de sodio\b/],
 ['acido citrico',/\bacido citrico\b/],
 ['policlorureto de aluminio',/\bpoliclorureto de aluminio\b/]
];
export function semanticCore(query){
 const q=normalize(query);
 const known=families.find(([,pattern])=>pattern.test(q));
 if(known)return known[0];
 // Strip only explicit terminal concentration/packaging qualifiers, not chemical identity.
 const reduced=q.replace(/\s+(?:\d+(?:[.,]\d+)?\s*(?:%|por cento|kg|litros?|ml|l))\s*$/,'').trim();
 return reduced!==q&&reduced.split(' ').length>=2?reduced:null;
}
export function coreMatches(text,query){
 const core=semanticCore(query);
 if(!core)return false;
 const observed=' '+normalize(text)+' ';
 if(observed.includes(' '+core+' '))return true;
 // Explicit aliases are discovery-only; never substitute another chemical family.
 if(core==='sulfato de aluminio')return /\b(?:sulfato aluminico|aluminium sulfate|aluminum sulfate)\b/.test(observed);
 return false;
}
