import { SupplierResult } from './result.js';

export class MouserSupplier {
  key = 'mouser';

  async search(partNumber) {
    const apiKey = process.env.MOUSER_API_KEY;

    if (!apiKey) {
      return new SupplierResult({
        status: 'missing_credentials',
        note: 'Defina MOUSER_API_KEY no arquivo .env.'
      });
    }

    try {
      const response = await fetch(`https://api.mouser.com/api/v1.0/search/partnumber?apiKey=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          SearchByPartRequest: {
            mouserPartNumber: partNumber,
            partSearchOptions: '3'
          }
        })
      });

      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);

      const data = await response.json();
      if (Array.isArray(data.Errors) && data.Errors.length > 0) {
        throw new Error(data.Errors.map((error) => {
          return [error.PropertyName, error.Message].filter(Boolean).join(': ');
        }).join('; '));
      }

      const part = data?.SearchResults?.Parts?.[0];
      if (!part) return new SupplierResult({ status: 'not_found' });

      const firstPrice = part.PriceBreaks?.[0] ?? {};
      return new SupplierResult({
        status: 'ok',
        mpn: part.ManufacturerPartNumber,
        manufacturer: part.Manufacturer,
        availability: part.Availability,
        currency: firstPrice.Currency,
        unitPrice: firstPrice.Price,
        minOrderQty: part.Min,
        orderNumber: part.MouserPartNumber,
        productUrl: part.ProductDetailUrl,
        priceBreaks: part.PriceBreaks?.map((priceBreak) => ({
          quantity: priceBreak.Quantity,
          price: priceBreak.Price,
          currency: priceBreak.Currency
        })) || []
      });
    } catch (error) {
      return new SupplierResult({ status: 'api_error', note: error.message });
    }
  }
}
