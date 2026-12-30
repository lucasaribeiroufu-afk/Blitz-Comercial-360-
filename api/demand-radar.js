import { protectedHandler } from "../src/server/serverAuth.js";
import { startBuyerRadar } from "../src/server/buyerRadar.js";
import { productRadarEnabled } from "../src/server/productRadar.js";
import { combinedProductRadar } from "../src/server/commercialProductRadar.js";
import { SearchError } from "../src/server/verifiedSearch.js";

// Express and Vercel share this same guarded dispatch; injectable only for isolated tests.
export function createDemandRadarHandler({env=process.env,verifyToken,productSearch=combinedProductRadar,legacySearch=startBuyerRadar}={}){
  return protectedHandler(async (body, deps) => {
    if (body.action === "product-radar-v1") {
      if (!productRadarEnabled(env)) throw new SearchError("Radar D101 restrito à homologação.", 403);
      try { return await productSearch(body); }
      catch (error) { if(error instanceof RangeError)throw new SearchError(error.message,400);throw error; }
    }
    return legacySearch({ ...body, includeMarketplaces: false }, { ...deps, freeOnly: true });
  },verifyToken);
}
export default createDemandRadarHandler();
