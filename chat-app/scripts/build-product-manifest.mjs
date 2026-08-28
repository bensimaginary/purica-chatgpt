// Generates lib/products.json (handle -> card data) from ../inputs/storefront_products.json.
// Rerun after refreshing the storefront JSON: node scripts/build-product-manifest.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, "..", "inputs", "storefront_products.json");
const out = path.join(root, "lib", "products.json");

// Same exclusions as the knowledge build (promo/clearance items).
const EXCLUDE = new Set(["frother-gift", "pet-recovery-gift", "free-sleep-support", "curcumin-1", "zensations-chilled-vibe"]);

const { products } = JSON.parse(fs.readFileSync(src, "utf-8"));
const manifest = {};
for (const p of products) {
  if (EXCLUDE.has(p.handle)) continue;
  const variants = p.variants.filter((v) => !/bonus|short.?dated|free/i.test(v.title));
  if (!variants.length) continue;
  const sizes = variants.map((v) => v.title).filter((t) => t !== "Default Title");
  const prices = variants.map((v) => Math.max(parseFloat(v.price), parseFloat(v.compare_at_price || "0")));
  manifest[p.handle] = {
    title: p.title.replace(/\*+$/, "").trim(),
    image: p.images?.[0]?.src ?? null,
    sizes: sizes.slice(0, 3).join(" · ") || null,
    fromPrice: Math.min(...prices).toFixed(2),
  };
}

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(manifest, null, 1));
console.log(`wrote ${out} (${Object.keys(manifest).length} products)`);
