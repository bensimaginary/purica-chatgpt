#!/usr/bin/env python3
"""Build AI-chat knowledge files from Shopify export + purica.com public data.

Inputs (same directory):
  inputs/Products.csv                      Matrixify product export
  inputs/Pages.csv                         Matrixify pages export
  inputs/storefront_products.json                    purica.com/collections/all/products.json (public source of truth)
  inputs/storefront_collections.json                    collection handle -> [product handles]
  inputs/Total sales by product - *.csv              Shopify sales report (bestseller ranking only)

Outputs (knowledge/):
  purica_products.md     One section per public product: description, benefits, FAQ, sizes, prices
  purica_guide.md        Goal -> product index, category map, bestsellers
  purica_company.md      Company story, policies, contact/store info

Rules: no sale/discount/promo data (compare-at prices, sale text, promo collections,
free-gift products are all excluded) so the knowledge base never quotes expired specials.
"""
import csv, glob, html, json, re
from html.parser import HTMLParser
from pathlib import Path

BASE = Path(__file__).parent
OUT = BASE / "knowledge"
OUT.mkdir(exist_ok=True)

# Promo/free-gift/clearance products: public but sales-related -> excluded entirely.
# curcumin-1 and zensations-chilled-vibe are short-dated "final sale" clearance listings.
EXCLUDE_HANDLES = {"frother-gift", "pet-recovery-gift", "free-sleep-support", "curcumin-1", "zensations-chilled-vibe"}
# Real purchasable non-supplement items: listed briefly, no deep detail.
MERCH_HANDLES = {
    "purica-gift-card",
    "purica-triskele-felt-tote-bag",
    "purica-triskele-sherpa-cozy-blanket",
    "purica-triskele-vegan-leather-notebook",
    "purica-triskele-water-bottle",
}

# ---------------------------------------------------------------- HTML -> text
class TextExtractor(HTMLParser):
    """Flatten HTML to readable plain text; tables become 'cell: cell' lines,
    list items become '- item' lines."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.row = None
        self.in_cell = False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th"):
            self.in_cell = True
            self.row is None and self.parts.append(" ")
        elif tag == "li":
            self.parts.append("\n- ")
        elif tag in ("p", "div", "br", "ul", "ol", "table", "h1", "h2", "h3", "h4", "figure"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("td", "th"):
            self.in_cell = False
        elif tag == "tr" and self.row is not None:
            cells = [c for c in self.row if c.strip()]
            if cells:
                self.parts.append("\n- " + ": ".join(cells))
            self.row = None
        elif tag in ("p", "div", "ul", "ol", "table"):
            self.parts.append("\n")

    def handle_data(self, data):
        if self.in_cell and self.row is not None:
            self.row.append(data.strip())
        elif self.row is None:
            self.parts.append(data)


def html_to_text(raw: str) -> str:
    if not raw:
        return ""
    raw = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw, flags=re.S | re.I)
    p = TextExtractor()
    p.feed(raw)
    text = "".join(p.parts)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    # drop google-sheets paste junk
    text = re.sub(r"\{\"2\":[^}]*\}[^ ]*", "", text)
    return text.strip()


def clean_title(t: str) -> str:
    return t.rstrip("*").strip()


# ---------------------------------------------------------------- load inputs
public = json.load(open(BASE / "inputs/storefront_products.json"))["products"]
public_handles = [p["handle"] for p in public if p["handle"] not in EXCLUDE_HANDLES]
collections = json.load(open(BASE / "inputs/storefront_collections.json"))

rows = list(csv.DictReader(open(BASE / "inputs/Products.csv", encoding="utf-8-sig")))
by_handle = {}
for r in rows:
    by_handle.setdefault(r["Handle"], []).append(r)

sales_file = glob.glob(str(BASE / "inputs/Total sales by product*.csv"))[0]
sales_rows = list(csv.DictReader(open(sales_file, encoding="utf-8-sig")))

Q_TITLE = "Metafield: custom.question_%d_title [single_line_text_field]"
Q_ANSWER = "Metafield: custom.question_%d_answer [multi_line_text_field]"

CATEGORY_LABEL = {
    "Pures": "Mushroom & Adaptogen Pures",
    "Purica Formulas": "Formulas (multi-ingredient blends)",
    "Horse Health": "Equine (horse) products",
    "Pet Health": "Pet products",
    "Starters": "Starter collections / bundles",
}

# goal -> collection handles that define it
GOAL_COLLECTIONS = [
    ("Sleep", ["sleep"]),
    ("Stress relief & relaxation", ["stress-relief-sleep"]),
    ("Immunity & probiotics", ["immunity-probiotics"]),
    ("Digestive & gut health", ["digestive-health"]),
    ("Pain, inflammation, joint & muscle relief", ["comfort-mobility"]),
    ("Energy, focus & memory", ["energy-memory"]),
    ("Healthy aging & antioxidants", ["healthy-aging"]),
    ("Pet health", ["pet-products", "pet-combos"]),
    ("Horse (equine) health", ["equine-products"]),
]


pub_by_handle = {p["handle"]: p for p in public}


def product_record(handle):
    """Merge export rows for one product into a dict."""
    prows = by_handle[handle]
    main = prows[0]
    # Variants from the live storefront JSON. Many products are on a storewide
    # promo at export time, so the regular price is compare_at when it's higher.
    variants = []
    for v in pub_by_handle[handle]["variants"]:
        if re.search(r"bonus|short.?dated|free", v["title"], re.I):
            continue  # promo SKUs stay out of the knowledge base
        price = max(float(v["price"]), float(v["compare_at_price"] or 0))
        size = v["title"] if v["title"] != "Default Title" else ""
        variants.append((size, f"{price:.2f}"))
    qas = []
    for i in (1, 2, 3, 4):
        t, a = main[Q_TITLE % i].strip(), main[Q_ANSWER % i].strip()
        if t and a:
            qas.append((t, html_to_text(a)))
    cats = json.loads(main["Metafield: custom.categories_filter [list.single_line_text_field]"] or "[]")
    rating = main["Metafield: reviews.rating [rating]"]
    rating = json.loads(rating)["value"] if rating else None
    rcount = main["Metafield: reviews.rating_count [number_integer]"] or None
    return {
        "handle": handle,
        "title": clean_title(main["Title"]),
        "url": main["URL"],
        "desc": html_to_text(main["Body HTML"]),
        "tags": main["Tags"],
        "cats": cats,
        "variants": variants,
        "qas": qas,
        "rating": rating,
        "rating_count": rcount,
    }


records = {h: product_record(h) for h in public_handles}
supplements = {h: r for h, r in records.items() if h not in MERCH_HANDLES}

# handle name collisions after asterisk-stripping (Curcumin vs Curcumin*)
titles_seen = {}
for h, r in supplements.items():
    titles_seen.setdefault(r["title"], []).append(h)
for title, hs in titles_seen.items():
    if len(hs) > 1:
        for h in hs:
            sizes = ", ".join(s for s, _ in supplements[h]["variants"])
            supplements[h]["title"] = f"{title} ({sizes})"

# ---------------------------------------------------------------- products file
lines = ["# Purica Product Catalog", ""]
lines.append(
    "Complete catalog of Purica products currently available at purica.com. "
    "Prices are in CAD and current as of the last update; sizes shown are the available formats."
)
lines.append("")
for h in public_handles:
    if h in MERCH_HANDLES:
        continue
    r = supplements[h]
    lines.append(f"## {r['title']}")
    lines.append(f"URL: {r['url']}")
    if r["cats"]:
        cat = ", ".join(CATEGORY_LABEL.get(c, c) for c in r["cats"] if c not in ("Blowout", "Combos"))
        if cat:
            lines.append(f"Category: {cat}")
    if r["variants"]:
        lines.append("Sizes and prices: " + "; ".join(f"{s or 'standard'} — ${p} CAD" for s, p in r["variants"]))
    if r["rating"] and r["rating_count"]:
        lines.append(f"Customer rating: {float(r['rating']):.1f}/5 ({r['rating_count']} reviews)")
    lines.append("")
    if r["desc"]:
        lines.append(r["desc"])
        lines.append("")
    for t, a in r["qas"]:
        lines.append(f"### {t}")
        lines.append(a)
        lines.append("")

lines.append("## Merchandise & gift cards")
lines.append("Purica also sells branded lifestyle merchandise and digital gift cards:")
for h in sorted(MERCH_HANDLES):
    r = records[h]
    price = "; ".join(f"{s or 'one size'} — ${p} CAD" for s, p in r["variants"])
    lines.append(f"- {r['title']} ({price}) — {r['url']}")
lines.append("")
(OUT / "purica_products.md").write_text("\n".join(lines), encoding="utf-8")

# ---------------------------------------------------------------- guide file
name_of = {h: supplements[h]["title"] for h in supplements}
g = ["# Purica Product Guide — What to Recommend", ""]
g.append("Use this guide to match a customer's wellness goal to Purica products, then see the product catalog for details.")
g.append("")
g.append("## Products by wellness goal")
g.append("")
for goal, cols in GOAL_COLLECTIONS:
    hs = []
    for c in cols:
        hs += [h for h in collections.get(c, []) if h in supplements and h not in hs]
    if not hs:
        continue
    g.append(f"### {goal}")
    for h in hs:
        g.append(f"- {name_of[h]}")
    g.append("")

g.append("## Product families")
g.append("")
fams = [
    ("Mushroom Pures (single-mushroom supplements)", "mushroom-pures"),
    ("Adaptogen Pures", "adaptogen-pures"),
    ("Formulas (multi-ingredient blends)", "formulas"),
    ("Zensations (functional beverage powders)", "zensations"),
    ("Single Ingredients", "single-ingredients"),
    ("Pet products", "pet-products"),
    ("Equine (horse) products", "equine-products"),
    ("Starter collections", "starters"),
]
for label, c in fams:
    hs = [h for h in collections.get(c, []) if h in supplements]
    if not hs:
        continue
    g.append(f"### {label}")
    for h in hs:
        g.append(f"- {name_of[h]}")
    g.append("")

# bestsellers: aggregate sales onto included handles, no dollar figures published
title_to_handle = {}
for h, r in supplements.items():
    title_to_handle[r["title"]] = h
ALIAS = {
    "Pet Curcumin + (Short dated)": "Pet Curcumin +",
    "Probiotic Intensive G.I.*": "Probiotic Intensive G.I.",
    "Probiotic Cardio*": "Probiotic Cardio",
    "Vegan MSM*": "Vegan MSM",
    "Recovery (US)": "Recovery",
    "Pet Recovery (US)": "Pet Recovery",
    "Equine Recovery (US)": "Equine Recovery",
}
totals = {}
for row in sales_rows:
    t = ALIAS.get(row["Product title"], clean_title(row["Product title"]))
    h = title_to_handle.get(t)
    if h:
        totals[h] = totals.get(h, 0) + float(row["Total sales"])
top = sorted(totals, key=lambda h: -totals[h])[:15]
g.append("## Bestsellers")
g.append("")
g.append("Purica's best-selling products, in order of popularity:")
for i, h in enumerate(top, 1):
    g.append(f"{i}. {name_of[h]}")
g.append("")
(OUT / "purica_guide.md").write_text("\n".join(g), encoding="utf-8")

# ---------------------------------------------------------------- company file
pages = {r["Handle"]: r for r in csv.DictReader(open(BASE / "inputs/Pages.csv", encoding="utf-8-sig"))}

c = ["# About Purica — Company, Policies & Contact", ""]
c.append("""## Company story

Purica is a Canadian nutraceutical (natural health products) company founded in 1999 by
Jason Watkin, who remains its owner and chief formulator. The company is 100% Canadian,
family-owned and operated — the Watkin family (Jason, Anna, Sarah, Olivia and Lucas) all
work at Purica — and manufactures and ships its products from its headquarters and
production facility in Duncan, British Columbia, Canada (in the Cowichan Valley on Vancouver Island).

Purica's first product, Recovery, launched from a proprietary formula the founder had been
giving away to help people, and it remains the flagship formula today. Over 25+ years Purica
has grown into a full line of mushroom and adaptogen supplements, multi-ingredient formulas,
Zensations functional beverages, and animal health products for pets and horses, while
contributing to Health Canada's nutraceutical standards.

Company milestones:
- 1999 — Purica founded in Canada by Jason Watkin as a pioneering nutraceutical company.
- First product Recovery launches, based on the proprietary formula he had been giving away to help people.
- Advanced product innovation and regulatory standards work, contributing to Health Canada's nutraceutical benchmarks.
- New production facility opens; continued expansion into consumer wellness products.
- 2024 — Purica celebrates 25 years of helping people with their wellness.

Purica's philosophy: "Nature. Science. You." — products inspired by nature, backed by science,
made with 100% compliance with Health Canada guidelines. Purica emphasizes Canadian-grown,
lab-cultivated mushrooms and clinically studied ingredients.

## Contact information

- Email: shop@purica.com
- Phone (Canada & USA, toll free): 1-877-746-9397
- Phone (other countries): (011) 250-746-9397
- Contact page: https://purica.com/pages/contact
- Location: Duncan, British Columbia, Canada
- To find a physical store that carries Purica products, use the store locator: https://purica.com/pages/store-locator

## Shipping & delivery

- Free shipping within Canada on orders over $75.
- Regular mail delivery within Canada: about 2 business days locally, 3 within the province,
  4 for national mail. Time frames are not guaranteed (weather and mail volume can affect delivery).

## Returns

- Contact shop@purica.com within 30 days of purchase and the Customer Experience Team will make it right.
- No refunds or exchanges on expired product.
- Questions: call 1-877-746-9397.

## Payment & taxes

- Accepted payment: Visa, Mastercard, Discover, American Express, PayPal. Visa Debit is not accepted.
- All prices are in Canadian dollars (CAD).
- The charge appears on statements as "PURICA - THE NUTRACEUTICAL".
- Orders shipped outside Canada: no taxes charged. Within Canada: GST/PST/HST charged where applicable.
- Orders are pre-authorized at purchase and charged before shipping.
- Backorders are not sent; reorder when the item shows available again on the product page.
- To change or cancel an order, contact Purica immediately after ordering — possible only if
  caught before it reaches the warehouse.

## Health disclaimer

Purica product information is for informational purposes only and is not a substitute for advice
from a physician or other health care professional. It should not be used for diagnosis or
treatment. Consult a health care professional before starting any diet, exercise or supplementation
program, and do not discontinue medical treatment without consulting a doctor.

## Helpful links

- FAQ: https://purica.com/pages/faq
- Store locator: https://purica.com/pages/store-locator
- Gift cards: https://purica.com/products/purica-gift-card
- Affiliate program: https://purica.com/pages/affiliate-program
""")
(OUT / "purica_company.md").write_text("\n".join(c), encoding="utf-8")

print("wrote", OUT / "purica_products.md", OUT / "purica_guide.md", OUT / "purica_company.md")
for h in public_handles:
    if h in supplements and not supplements[h]["desc"]:
        print("WARN no description:", h)
