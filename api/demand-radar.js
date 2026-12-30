import { protectedHandler } from "../src/server/serverAuth.js";
import { startBuyerRadar } from "../src/server/buyerRadar.js";
import { productRadar, productRadarEnabled } from "../src/server/productRadar.js";
import { SearchError } from "../src/server/verifiedSearch.js";

export default protectedHandler((body, deps) => {
  if (body.action === "product-radar-v1") {
    if (!productRadarEnabled()) throw new SearchError("Radar D101 restrito à homologação.", 403);
    return productRadar(body);
  }
  return startBuyerRadar({ ...body, includeMarketplaces: false }, { ...deps, freeOnly: true });
});
