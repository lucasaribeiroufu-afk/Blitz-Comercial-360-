// Institutional seeds are discovery hints, not verified buyer or procurement records.
// Reviewed public links from previous research; original pages must still be read.
import {normalize} from '../src/server/verifiedSearch.js';
const water=[
 'https://www.uberlandia.mg.gov.br/prefeitura/orgaos-municipais/dmae/tratamento-de-agua/',
 'https://www.uberlandia.mg.gov.br/prefeitura/orgaos-municipais/dmae/transparencia-dmae/licitacoes-dmae/',
 'https://www.copasa.com.br/wps/portal/internet/agua-de-qualidade/tratamento-da-agua',
 'https://wwwapp.copasa.com.br/servicos/RDC/Rdc/'
];
export function institutionalSeeds(input){
 if(input.audience==='b2c')return [];
 const q=normalize(input.query);
 if(!/sulfato de aluminio|policlor(?:eto|ureto) de aluminio|hipoclorito de sodio|tratamento de agua|tratamento de efluentes/.test(q))return [];
 const region=normalize(input.location);
 if(region==='brasil')return water;
 if(region==='uberlandia mg')return water.slice(0,2);
 return [];
}
