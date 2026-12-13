import { reasonReference } from "./review-policy";

const currency = new Intl.NumberFormat("en-PK", {
  style: "currency", currency: "PKR", currencyDisplay: "code", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function humanize(value: string) {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function reasonText(reason: string | null | undefined) {
  return reason ? reasonReference.get(reason)?.summary ?? humanize(reason) : "—";
}

export function amount(minor: number | null | undefined) {
  return minor === null || minor === undefined ? "—" : currency.format(minor / 100);
}
