import { SupplierResult } from './result.js';

export class DigiKeySupplier {
  key = 'digikey';

  async search(partNumber) {
    const clientId = process.env.DIGIKEY_CLIENT_ID;
    const clientSecret = process.env.DIGIKEY_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return new SupplierResult({
        status: 'missing_credentials',
        note: 'Defina DIGIKEY_CLIENT_ID e DIGIKEY_CLIENT_SECRET no arquivo .env.'
      });
    }

    const sandbox = String(process.env.DIGIKEY_SANDBOX || 'false').toLowerCase() === 'true';
    const baseUrl = sandbox ? 'https://sandbox-api.digikey.com' : 'https://api.digikey.com';

    try {
      const tokenResponse = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({ grant_type: 'client_credentials' })
      });

      if (!tokenResponse.ok) throw new Error(`${tokenResponse.status} ${tokenResponse.statusText}`);
      const tokenData = await tokenResponse.json();

      const response = await fetch(`${baseUrl}/products/v4/search/keyword`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json',
          'X-DIGIKEY-Client-Id': clientId,
          'X-DIGIKEY-Locale-Site': 'DE',
          'X-DIGIKEY-Locale-Language': 'en',
          'X-DIGIKEY-Locale-Currency': 'EUR'
        },
        body: JSON.stringify({ Keywords: partNumber, Limit: 1 })
      });

      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const data = await response.json();
      const product = data?.Products?.[0];
      if (!product) return new SupplierResult({ status: 'not_found' });

      const variation = selectBestVariation(product.ProductVariations || []);
      const firstPrice = variation.StandardPricing?.[0] ?? {};
      return new SupplierResult({
        status: 'ok',
        mpn: product.ManufacturerProductNumber,
        manufacturer: product.Manufacturer?.Name,
        availability: variation.QuantityAvailableforPackageType ?? product.QuantityAvailable,
        currency: firstPrice.Currency || 'EUR',
        unitPrice: firstPrice.UnitPrice ?? product.UnitPrice,
        minOrderQty: variation.MinimumOrderQuantity,
        orderNumber: variation.DigiKeyProductNumber,
        productUrl: product.ProductUrl,
        priceBreaks: variation.StandardPricing?.map((priceBreak) => ({
          quantity: priceBreak.BreakQuantity,
          price: priceBreak.UnitPrice,
          currency: firstPrice.Currency || 'EUR'
        })) || []
      });
    } catch (error) {
      return new SupplierResult({ status: 'api_error', note: error.message });
    }
  }
}

function selectBestVariation(variations) {
  return variations.find((variation) => variation.StandardPricing?.length)
    || variations.find((variation) => variation.QuantityAvailableforPackageType > 0)
    || variations[0]
    || {};
}
