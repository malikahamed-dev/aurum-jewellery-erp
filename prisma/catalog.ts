/**
 * Aurum reference catalogue: categories, designs, locations and opening metal rates.
 * Used by prisma/bootstrap.ts to prepare a fresh workspace. No demo transactions live here.
 */

export type CatalogMetal = "GOLD" | "SILVER" | "PLATINUM";
export type CatalogMaking = "PERCENT" | "PER_GRAM" | "FLAT";

export interface CatalogStone {
  stoneType: string;
  caratMin: number;
  caratMax: number;
  valuePerCarat: number;
  color?: string;
  clarity?: string;
  cut?: string;
}

export interface CatalogVariant {
  sku: string;
  metalType: CatalogMetal;
  purity: string;
  fineness: number;
  size?: string;
  stoneSummary?: string;
  makingType: CatalogMaking;
  makingValue: string;
  wastagePct: string;
  reorderLevel: number;
  netMin: number;
  netMax: number;
  stones?: CatalogStone[];
  /** Relative turnover: light pieces sell often, heavy pieces move through wholesale. */
  pace: "fast" | "medium" | "slow";
}

export interface CatalogDesign {
  code: string;
  name: string;
  category: string;
  collection: string;
  description: string;
  imageKey: string;
  variants: CatalogVariant[];
}

export const CATEGORIES = [
  { name: "Rings", slug: "rings", hsnCode: "7113", gstRate: "3", description: "Solitaires, bands and statement rings in gold and kundan." },
  { name: "Necklaces", slug: "necklaces", hsnCode: "7113", gstRate: "3", description: "Bridal haars, polki sets and diamond line necklaces." },
  { name: "Earrings", slug: "earrings", hsnCode: "7113", gstRate: "3", description: "Jhumkas, chandbalis and everyday diamond studs." },
  { name: "Bangles & Bracelets", slug: "bangles-bracelets", hsnCode: "7113", gstRate: "3", description: "Kadas, tennis bracelets and silver bangles." },
  { name: "Mangalsutra", slug: "mangalsutra", hsnCode: "7113", gstRate: "3", description: "Modern and traditional mangalsutra." },
  { name: "Pendants", slug: "pendants", hsnCode: "7113", gstRate: "3", description: "Gem-set pendants and lockets." },
  { name: "Chains", slug: "chains", hsnCode: "7113", gstRate: "3", description: "Rope, box and rope-cut chains by weight." },
  { name: "Silver Articles", slug: "silver-articles", hsnCode: "7114", gstRate: "3", description: "Silver idols, payal and gifting articles." },
] as const;

// GST rates here are starter defaults (3% GST on jewellery). Confirm them with your tax advisor.

export const DESIGNS: CatalogDesign[] = [
  {
    code: "RNG-001",
    name: "Lotus Meenakari Ring",
    category: "Rings",
    collection: "Jaipur Atelier",
    description: "Hand-painted meenakari lotus on 18K gold with a pavé diamond centre.",
    imageKey: "ring",
    variants: [
      {
        sku: "RNG-LOT-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        size: "13 (adjustable)",
        stoneSummary: "Pavé diamonds, 0.16–0.22 ct",
        makingType: "PERCENT",
        makingValue: "14",
        wastagePct: "6",
        reorderLevel: 4,
        netMin: 4.1,
        netMax: 5.6,
        pace: "fast",
        stones: [{ stoneType: "Diamond", caratMin: 0.16, caratMax: 0.22, valuePerCarat: 42000, color: "F–G", clarity: "VS", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "RNG-002",
    name: "Kundan Halo Ring",
    category: "Rings",
    collection: "Rajwada",
    description: "Uncut kundan halo set in 22K gold with a traditional closed-back setting.",
    imageKey: "ring",
    variants: [
      {
        sku: "RNG-KUN-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        size: "14",
        stoneSummary: "Kundan, 1.6–2.2 ct",
        makingType: "PERCENT",
        makingValue: "12",
        wastagePct: "5",
        reorderLevel: 3,
        netMin: 6.6,
        netMax: 8.4,
        pace: "medium",
        stones: [{ stoneType: "Kundan", caratMin: 1.6, caratMax: 2.2, valuePerCarat: 6500, color: "White", clarity: "—", cut: "Uncut" }],
      },
    ],
  },
  {
    code: "RNG-003",
    name: "Aura Solitaire Ring",
    category: "Rings",
    collection: "Aura",
    description: "Six-prong solitaire on a knife-edge 18K band, IGI certified.",
    imageKey: "ring",
    variants: [
      {
        sku: "RNG-AUR-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        size: "12",
        stoneSummary: "Solitaire diamond, 0.38–0.46 ct",
        makingType: "PERCENT",
        makingValue: "16",
        wastagePct: "4",
        reorderLevel: 2,
        netMin: 3.3,
        netMax: 4.2,
        pace: "fast",
        stones: [{ stoneType: "Diamond", caratMin: 0.38, caratMax: 0.46, valuePerCarat: 150000, color: "E–F", clarity: "VVS2", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "RNG-004",
    name: "Classic Comfort Band",
    category: "Rings",
    collection: "Everyday Gold",
    description: "Plain 22K comfort-fit band with a soft-chamfered edge.",
    imageKey: "ring",
    variants: [
      {
        sku: "RNG-BND-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        size: "16",
        makingType: "FLAT",
        makingValue: "4200",
        wastagePct: "3",
        reorderLevel: 5,
        netMin: 4.8,
        netMax: 6.6,
        pace: "fast",
      },
    ],
  },
  {
    code: "NCK-001",
    name: "Rani Haar",
    category: "Necklaces",
    collection: "Rajwada",
    description: "Three-tier bridal haar in 22K gold with zircon and red enamel detailing.",
    imageKey: "necklace",
    variants: [
      {
        sku: "NCK-RAN-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        stoneSummary: "Zircon & enamel, 3.2–4.0 ct",
        makingType: "PERCENT",
        makingValue: "13",
        wastagePct: "7",
        reorderLevel: 2,
        netMin: 38,
        netMax: 49,
        pace: "slow",
        stones: [{ stoneType: "Zircon", caratMin: 3.2, caratMax: 4.0, valuePerCarat: 2200, color: "White", clarity: "SI", cut: "Pear" }],
      },
    ],
  },
  {
    code: "NCK-002",
    name: "Polki Ghazal Necklace",
    category: "Necklaces",
    collection: "Rajwada",
    description: "Uncut polki choker with emerald drops and a silk-threaded adjustable dori.",
    imageKey: "necklace",
    variants: [
      {
        sku: "NCK-POL-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        stoneSummary: "Polki 7.5–9.5 ct · Zambian emerald 3.5–4.5 ct",
        makingType: "PERCENT",
        makingValue: "15",
        wastagePct: "6",
        reorderLevel: 2,
        netMin: 46,
        netMax: 58,
        pace: "slow",
        stones: [
          { stoneType: "Polki Diamond", caratMin: 7.5, caratMax: 9.5, valuePerCarat: 8500, color: "White", clarity: "SI–I", cut: "Uncut" },
          { stoneType: "Emerald", caratMin: 3.5, caratMax: 4.5, valuePerCarat: 5500, color: "Green", clarity: "Translucent", cut: "Pear drop" },
        ],
      },
    ],
  },
  {
    code: "NCK-003",
    name: "Temple Antique Necklace",
    category: "Necklaces",
    collection: "Devi",
    description: "Antique-finish temple necklace with ruby cabochons and lakshmi motifs.",
    imageKey: "necklace",
    variants: [
      {
        sku: "NCK-TMP-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        stoneSummary: "Burmese ruby, 5.0–6.5 ct",
        makingType: "PERCENT",
        makingValue: "14",
        wastagePct: "8",
        reorderLevel: 2,
        netMin: 52,
        netMax: 66,
        pace: "slow",
        stones: [{ stoneType: "Ruby", caratMin: 5.0, caratMax: 6.5, valuePerCarat: 5200, color: "Pigeon red", clarity: "Opaque", cut: "Cabochon" }],
      },
    ],
  },
  {
    code: "NCK-004",
    name: "Serene Diamond Line Necklace",
    category: "Necklaces",
    collection: "Aura",
    description: "Flexible 18K line necklace set with 2.8–3.4 ct of brilliant-cut diamonds.",
    imageKey: "necklace",
    variants: [
      {
        sku: "NCK-SRN-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        stoneSummary: "Diamonds, 2.8–3.4 ct",
        makingType: "PERCENT",
        makingValue: "18",
        wastagePct: "4",
        reorderLevel: 1,
        netMin: 14,
        netMax: 18.5,
        pace: "slow",
        stones: [{ stoneType: "Diamond", caratMin: 2.8, caratMax: 3.4, valuePerCarat: 58000, color: "F–G", clarity: "VS", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "ERG-001",
    name: "Noor Jhumka",
    category: "Earrings",
    collection: "Noor",
    description: "Domed jhumka with pearl fringe and cubic zirconia accents, 22K gold.",
    imageKey: "earring",
    variants: [
      {
        sku: "ERG-NOR-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        stoneSummary: "Pearl & cubic zirconia, 1.4–1.9 ct",
        makingType: "PERCENT",
        makingValue: "13",
        wastagePct: "6",
        reorderLevel: 4,
        netMin: 10.5,
        netMax: 14.2,
        pace: "medium",
        stones: [{ stoneType: "Pearl", caratMin: 1.4, caratMax: 1.9, valuePerCarat: 4200, color: "Cream", clarity: "—", cut: "Drop" }],
      },
    ],
  },
  {
    code: "ERG-002",
    name: "Chandbali Heritage",
    category: "Earrings",
    collection: "Rajwada",
    description: "Crescent chandbali with emerald beads and kundan work, 22K gold.",
    imageKey: "earring",
    variants: [
      {
        sku: "ERG-CHN-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        stoneSummary: "Emerald beads, 1.8–2.4 ct",
        makingType: "PERCENT",
        makingValue: "14",
        wastagePct: "7",
        reorderLevel: 3,
        netMin: 13.5,
        netMax: 18,
        pace: "medium",
        stones: [{ stoneType: "Emerald", caratMin: 1.8, caratMax: 2.4, valuePerCarat: 5000, color: "Green", clarity: "Translucent", cut: "Bead" }],
      },
    ],
  },
  {
    code: "ERG-003",
    name: "Diamond Drop Studs",
    category: "Earrings",
    collection: "Aura",
    description: "Everyday 18K drop studs with 0.72–0.90 ct of brilliant-cut diamonds.",
    imageKey: "earring",
    variants: [
      {
        sku: "ERG-DRP-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        stoneSummary: "Diamonds, 0.72–0.90 ct",
        makingType: "PERCENT",
        makingValue: "18",
        wastagePct: "4",
        reorderLevel: 3,
        netMin: 3.6,
        netMax: 5.1,
        pace: "fast",
        stones: [{ stoneType: "Diamond", caratMin: 0.72, caratMax: 0.9, valuePerCarat: 68000, color: "F–G", clarity: "VS", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "BNG-001",
    name: "Rajwadi Kada",
    category: "Bangles & Bracelets",
    collection: "Rajwada",
    description: "Broad 22K kada with antique engraving and a secure push-lock clasp.",
    imageKey: "bangle",
    variants: [
      {
        sku: "BNG-RAJ-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        size: "2.6",
        makingType: "PERCENT",
        makingValue: "12",
        wastagePct: "6",
        reorderLevel: 3,
        netMin: 28,
        netMax: 36.5,
        pace: "slow",
      },
    ],
  },
  {
    code: "BNG-002",
    name: "Eternity Tennis Bracelet",
    category: "Bangles & Bracelets",
    collection: "Aura",
    description: "18K tennis bracelet with 2.4–3.0 ct of box-set diamonds and double safety catch.",
    imageKey: "bangle",
    variants: [
      {
        sku: "BNG-TEN-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        size: "17 cm",
        stoneSummary: "Diamonds, 2.4–3.0 ct",
        makingType: "PERCENT",
        makingValue: "16",
        wastagePct: "4",
        reorderLevel: 2,
        netMin: 9.4,
        netMax: 12.2,
        pace: "medium",
        stones: [{ stoneType: "Diamond", caratMin: 2.4, caratMax: 3.0, valuePerCarat: 46000, color: "G–H", clarity: "VS–SI", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "BNG-003",
    name: "Filigree Silver Bangle",
    category: "Bangles & Bracelets",
    collection: "Silver Studio",
    description: "Handcrafted 925 silver bangle with jaali filigree work.",
    imageKey: "bangle",
    variants: [
      {
        sku: "BNG-FIL-925",
        metalType: "SILVER",
        purity: "925",
        fineness: 925,
        size: "2.5",
        makingType: "PER_GRAM",
        makingValue: "45",
        wastagePct: "2",
        reorderLevel: 6,
        netMin: 42,
        netMax: 56,
        pace: "fast",
      },
    ],
  },
  {
    code: "MNG-001",
    name: "Surya Diamond Mangalsutra",
    category: "Mangalsutra",
    collection: "Aura",
    description: "18K gold and black-bead mangalsutra with a diamond-set sun pendant.",
    imageKey: "mangalsutra",
    variants: [
      {
        sku: "MNG-SUR-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        stoneSummary: "Diamonds, 0.50–0.65 ct",
        makingType: "PERCENT",
        makingValue: "15",
        wastagePct: "5",
        reorderLevel: 3,
        netMin: 8.8,
        netMax: 12.4,
        pace: "medium",
        stones: [{ stoneType: "Diamond", caratMin: 0.5, caratMax: 0.65, valuePerCarat: 62000, color: "F–G", clarity: "VS", cut: "Round brilliant" }],
      },
    ],
  },
  {
    code: "PND-001",
    name: "Emerald Eternity Pendant",
    category: "Pendants",
    collection: "Aura",
    description: "Emerald-cut Zambian emerald bezel pendant on an 18K bail.",
    imageKey: "pendant",
    variants: [
      {
        sku: "PND-EMR-18K",
        metalType: "GOLD",
        purity: "18K",
        fineness: 750,
        stoneSummary: "Zambian emerald, 1.2–1.6 ct",
        makingType: "PERCENT",
        makingValue: "16",
        wastagePct: "4",
        reorderLevel: 3,
        netMin: 3.1,
        netMax: 4.5,
        pace: "fast",
        stones: [{ stoneType: "Emerald", caratMin: 1.2, caratMax: 1.6, valuePerCarat: 28000, color: "Green", clarity: "Transparent", cut: "Emerald" }],
      },
    ],
  },
  {
    code: "CHN-001",
    name: "Rope Chain 20 inch",
    category: "Chains",
    collection: "Everyday Gold",
    description: "Solid 22K rope chain, 20 inch, with a lobster clasp.",
    imageKey: "chain",
    variants: [
      {
        sku: "CHN-ROP-22K",
        metalType: "GOLD",
        purity: "22K",
        fineness: 916,
        size: '20"',
        makingType: "PER_GRAM",
        makingValue: "180",
        wastagePct: "4",
        reorderLevel: 4,
        netMin: 11,
        netMax: 14.6,
        pace: "medium",
      },
    ],
  },
  {
    code: "SLV-001",
    name: "Ganesha Silver Idol",
    category: "Silver Articles",
    collection: "Silver Studio",
    description: "925 silver Ganesha idol with oxidised detailing, ideal for gifting and griha pravesh.",
    imageKey: "silver",
    variants: [
      {
        sku: "SLV-GAN-925",
        metalType: "SILVER",
        purity: "925",
        fineness: 925,
        makingType: "FLAT",
        makingValue: "1800",
        wastagePct: "0",
        reorderLevel: 5,
        netMin: 74,
        netMax: 96,
        pace: "fast",
      },
    ],
  },
  {
    code: "SLV-002",
    name: "Silver Payal Pair",
    category: "Silver Articles",
    collection: "Silver Studio",
    description: "Pair of 925 silver anklets with ghungroo bells, sold as a single serialized set.",
    imageKey: "silver",
    variants: [
      {
        sku: "SLV-PAY-925",
        metalType: "SILVER",
        purity: "925",
        fineness: 925,
        size: "10 inch",
        makingType: "PER_GRAM",
        makingValue: "42",
        wastagePct: "2",
        reorderLevel: 6,
        netMin: 58,
        netMax: 76,
        pace: "fast",
      },
    ],
  },
];

export const LOCATIONS = [
  {
    code: "CW",
    name: "Central Warehouse, Jaipur",
    type: "CENTRAL_WAREHOUSE" as const,
    branchType: null,
    address: "Plot 22, Sitapura Gems & Jewellery Zone, Tonk Road",
    city: "Jaipur",
    state: "Rajasthan",
    pincode: "302022",
    phone: "+91 141 400 1180",
    email: "warehouse@aurumjewels.example",
    gstin: "08AAACA1234A1Z5",
    managerName: "Rakesh Solanki",
    isPrimary: true,
  },
  {
    code: "JB",
    name: "Johari Bazaar Flagship",
    type: "BRANCH" as const,
    branchType: "RETAIL" as const,
    address: "14, Johari Bazaar, Near Hawa Mahal",
    city: "Jaipur",
    state: "Rajasthan",
    pincode: "302003",
    phone: "+91 141 400 1188",
    email: "joharibazaar@aurumjewels.example",
    gstin: "08AAACA1234A2Z4",
    managerName: "Meera Kapoor",
    isPrimary: false,
  },
  {
    code: "MUM",
    name: "Zaveri Bazaar Wholesale",
    type: "BRANCH" as const,
    branchType: "WHOLESALE" as const,
    address: "Shop 9, Kalbadevi Road, Zaveri Bazaar",
    city: "Mumbai",
    state: "Maharashtra",
    pincode: "400002",
    phone: "+91 22 4000 1188",
    email: "mumbai@aurumjewels.example",
    gstin: "27AAACA1234A3Z3",
    managerName: "Kunal Shah",
    isPrimary: false,
  },
  {
    code: "AHM",
    name: "CG Road, Ahmedabad",
    type: "BRANCH" as const,
    branchType: "HYBRID" as const,
    address: "208, Sarthik Complex, CG Road, Navrangpura",
    city: "Ahmedabad",
    state: "Gujarat",
    pincode: "380009",
    phone: "+91 79 4000 1188",
    email: "ahmedabad@aurumjewels.example",
    gstin: "24AAACA1234A4Z2",
    managerName: "Devang Patel",
    isPrimary: false,
  },
];

export interface CatalogRate {
  metalType: CatalogMetal;
  purity: string;
  fineness: number;
  ratePerGram: number;
}

/** Opening rate card. Publish fresh rates from Settings as market prices move. */
export const RATES: CatalogRate[] = [
  { metalType: "GOLD", purity: "24K", fineness: 999, ratePerGram: 8285 },
  { metalType: "GOLD", purity: "22K", fineness: 916, ratePerGram: 7595 },
  { metalType: "GOLD", purity: "18K", fineness: 750, ratePerGram: 6220 },
  { metalType: "SILVER", purity: "925", fineness: 925, ratePerGram: 98.54 },
];
