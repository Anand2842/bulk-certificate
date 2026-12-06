export const FREE_CERTIFICATES = 50;
export const MAX_SELF_SERVE_CERTIFICATES = 5000;
export const ENTERPRISE_EMAIL = "support@certifypro.app";

export const creditPacks = [
  { quantity: 100, ratePaise: 300 },
  { quantity: 500, ratePaise: 200 },
  { quantity: 1000, ratePaise: 150 },
] as const;

export function quoteCreditPack(quantity: number): number | null {
  const pack = creditPacks.find((option) => option.quantity === quantity);
  if (pack) return quantity * pack.ratePaise;
  if (Number.isInteger(quantity) && quantity > 1000 && quantity <= MAX_SELF_SERVE_CERTIFICATES) {
    return quantity * 100;
  }
  return null;
}

export function formatRupees(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}
