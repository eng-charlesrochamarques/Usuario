export class SupplierResult {
  constructor({
    status,
    mpn = '',
    manufacturer = '',
    availability = '',
    currency = '',
    unitPrice = '',
    minOrderQty = '',
    orderNumber = '',
    productUrl = '',
    note = '',
    priceBreaks = []
  }) {
    this.status = status;
    this.mpn = mpn;
    this.manufacturer = manufacturer;
    this.availability = availability;
    this.currency = currency;
    this.unitPrice = unitPrice;
    this.minOrderQty = minOrderQty;
    this.orderNumber = orderNumber;
    this.productUrl = productUrl;
    this.note = note;
    this.priceBreaks = normalizePriceBreaks(priceBreaks);
  }

  toColumns(prefix) {
    return [
      [`${prefix}_status`, this.status],
      [`${prefix}_mpn`, this.mpn],
      [`${prefix}_manufacturer`, this.manufacturer],
      [`${prefix}_availability`, this.availability],
      [`${prefix}_currency`, this.currency],
      [`${prefix}_unit_price`, this.unitPrice],
      [`${prefix}_min_order_qty`, this.minOrderQty],
      [`${prefix}_order_number`, this.orderNumber],
      [`${prefix}_product_url`, this.productUrl],
      [`${prefix}_note`, this.note]
    ];
  }
}

export function getUnitPriceForQuantity(result, quantity) {
  const requestedQuantity = normalizeNumber(quantity) || 1;
  const minOrderQty = normalizeNumber(result.minOrderQty) || 1;
  const quoteQuantity = Math.max(requestedQuantity, minOrderQty);

  const matchingBreak = result.priceBreaks
    .filter((priceBreak) => priceBreak.quantity <= quoteQuantity)
    .sort((left, right) => right.quantity - left.quantity)[0];

  return matchingBreak?.price ?? normalizeNumber(result.unitPrice);
}

export function normalizeNumber(value) {
  const number = Number.parseFloat(String(value ?? '').replace(/[^\d,.-]/g, '').replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function normalizePriceBreaks(priceBreaks) {
  return priceBreaks
    .map((priceBreak) => ({
      quantity: normalizeNumber(priceBreak.quantity ?? priceBreak.BreakQuantity ?? priceBreak.Quantity),
      price: normalizeNumber(priceBreak.price ?? priceBreak.PriceValue ?? priceBreak.UnitPrice ?? priceBreak.Price),
      currency: priceBreak.currency ?? priceBreak.Currency ?? ''
    }))
    .filter((priceBreak) => priceBreak.quantity && priceBreak.price !== null)
    .sort((left, right) => left.quantity - right.quantity);
}
