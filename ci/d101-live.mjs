// Read-only, single real call sequence. No retries after any source failure.
import {productRadar} from '../src/server/productRadar.js';
if(process.env.D101_PUBLIC_PROBE!=='PNCP_READ_ONLY'||process.env.GITHUB_REF!=='refs/heads/d101-product-radar-staging')throw Error('Isolated runner only');
for(const query of ['sulfato de alumínio líquido 25%','tinta impermeabilizante 18 L','revestimento antiderrapante']){
 const r=await productRadar({query,location:'Brasil'});
 const {candidates,...source}=r.publicDemand;
 console.log(JSON.stringify({product:query,observedAt:r.observedAt,elapsedMs:r.elapsedMs,...source,candidateCount:candidates.length,quoteCounts:null,commercialReady:false}));
 if(source.failures||source.status==='unavailable')break;
}
