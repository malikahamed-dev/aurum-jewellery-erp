import {
  ArrowLeftRight,
  BarChart3,
  Gem,
  Handshake,
  LayoutDashboard,
  Coins,
  ReceiptText,
  ScanBarcode,
  ScrollText,
  Settings,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  pos: ScanBarcode,
  invoices: ReceiptText,
  wholesale: Handshake,
  inventory: Gem,
  lots: Coins,
  transfers: ArrowLeftRight,
  purchases: Truck,
  parties: Users,
  finance: Wallet,
  reports: BarChart3,
  settings: Settings,
  audit: ScrollText,
};

export function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? LayoutDashboard;
  return <Icon className={className} />;
}
