import { protectedHandler } from "../src/server/serverAuth.js";
import { startBuyerRadar } from "../src/server/buyerRadar.js";
import { productRadarEnabled } from "../src/server/productRadar.js";
import { combinedProductRadar } from "../src/server/commercialProductRadar.js";
import { submitRegionalReview, ProspectTransferError } from "../src/server/regionalProspectTransfer.js";
import { SearchError } from "../src/server/verifiedSearch.js";

// Express and Vercel share this same guarded dispatch; injectable only for isolated tests.
export function createDemandRadarHandler({env=process.env,verifyToken,productSearch=combinedProductRadar,legacySearch=startBuyerRadar,prospectReview=submitRegionalReview}={}){
  return protectedHandler(async (body, deps) => {
    if (body.action === "regional-prospect-review-v1") {
      if (!productRadarEnabled(env)||!env.BLITZ_PROSPECT_OWNER_UID||deps.userId!==env.BLITZ_PROSPECT_OWNER_UID) throw new SearchError("Revisão de prospectos restrita ao proprietário em homologação.",403);
      try { return await prospectReview(body,deps.userId,env); }
      catch (error) { if(error instanceof RangeError)throw new SearchError("Seleção inválida.",400);
        if(error instanceof ProspectTransferError&&error.kind==="conflict")throw new SearchError("Registro conflitante. Revise a fonte antes de repetir.",409);
        if(error instanceof ProspectTransferError&&error.kind==="rejected")throw new SearchError("O receptor rejeitou a solicitação.",400);
        throw new SearchError("Transferência não confirmada. O servidor gratuito pode estar despertando; aguarde cerca de um minuto e reenvie a mesma seleção.",503); }
    }
    if (body.action === "product-radar-v1") {
      if (!productRadarEnabled(env)) throw new SearchError("Radar D101 restrito à homologação.", 403);
      try { return await productSearch(body); }
      catch (error) { if(error instanceof RangeError)throw new SearchError(error.message,400);throw error; }
    }
    return legacySearch({ ...body, includeMarketplaces: false }, { ...deps, freeOnly: true });
  },verifyToken);
}
export default createDemandRadarHandler();
