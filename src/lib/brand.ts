export const BRAND = {
  name: "Aurum",
  legalName: "Aurum Jewels Pvt. Ltd.",
  tagline: "Jewellery ERP",
  address: "14, Johari Bazaar, Jaipur, Rajasthan 302003",
  gstin: "08AAACA1234A1Z5",
  phone: "+91 141 400 1188",
  email: "care@aurumjewels.example",
  currency: "INR",
  timezone: "Asia/Kolkata",
} as const;

export const DEMO_USERS = [
  { email: "owner@aurum.local", password: "Aurum@2026", label: "Aarav Mehta", role: "Owner / CEO" },
  { email: "warehouse@aurum.local", password: "Aurum@2026", label: "Rakesh Solanki", role: "Central Warehouse Manager" },
  { email: "branch@aurum.local", password: "Aurum@2026", label: "Meera Kapoor", role: "Branch Manager" },
  { email: "cashier@aurum.local", password: "Aurum@2026", label: "Sanya Bhatia", role: "Retail Sales Executive" },
] as const;
