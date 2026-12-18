// Produce a local planning file. No credentials or App Store Connect mutations.
import { writeFileSync } from "node:fs";
import { SHOP_ITEMS } from "../src/digitalShop.mjs";

const products = SHOP_ITEMS.map(({ productId, label, type, price, suggestedCents }) => ({
  productId, type: "NON_CONSUMABLE", referenceName: "SeaRealm · " + label,
  enUS: { displayName: label, description: type === "Condition"
    ? "One digital Condition card for your collection." : "One digital card for your SeaRealm collection." },
  suggestedUSPrice: (suggestedCents / 100).toFixed(2), earnedCredits: price,
}));
if (new Set(products.map(p => p.productId)).size !== products.length ||
    products.some(p => !/^com\.searealm\.simulator\.card\.[a-z0-9._-]+$/.test(p.productId) ||
      p.productId.length > 100 || p.enUS.displayName.length > 30)) throw Error("Check the card product IDs and titles.");
const json = JSON.stringify(products, null, 2) + "\n";
if (process.argv[2]) writeFileSync(process.argv[2], json);
else process.stdout.write(json);
