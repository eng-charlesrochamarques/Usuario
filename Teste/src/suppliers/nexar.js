import { SupplierResult } from './result.js';

const query = `
query SearchPart($q: String!) {
  supSearch(q: $q, limit: 1) {
    results {
      part {
        mpn
        octopartUrl
        manufacturer { name }
        sellers {
          offers {
            inventoryLevel
            moq
            prices {
              quantity
              price
              currency
            }
          }
        }
      }
    }
  }
}`;

export class NexarSupplier {
  key = 'octopart';
  #accessToken = '';

  async search(partNumber) {
    try {
      const accessToken = await this.#getAccessToken();

      const response = await fetch('https://api.nexar.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query, variables: { q: partNumber } })
      });

      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const data = await response.json();
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        throw new Error(data.errors.map((error) => error.message).join('; '));
      }

      const part = data?.data?.supSearch?.results?.[0]?.part;
      if (!part) return new SupplierResult({ status: 'not_found' });

      const offer = part.sellers?.find((seller) => seller.offers?.length)?.offers?.[0] ?? {};
      const price = offer.prices?.[0] ?? {};

      return new SupplierResult({
        status: 'ok',
        mpn: part.mpn,
        manufacturer: part.manufacturer?.name,
        availability: offer.inventoryLevel,
        currency: price.currency,
        unitPrice: price.price,
        minOrderQty: offer.moq,
        productUrl: part.octopartUrl,
        priceBreaks: offer.prices?.map((priceBreak) => ({
          quantity: priceBreak.quantity,
          price: priceBreak.price,
          currency: priceBreak.currency
        })) || []
      });
    } catch (error) {
      return new SupplierResult({ status: 'api_error', note: error.message });
    }
  }

  async #getAccessToken() {
    if (this.#accessToken) return this.#accessToken;

    const configuredToken = process.env.NEXAR_ACCESS_TOKEN;
    if (configuredToken) {
      this.#accessToken = configuredToken;
      return this.#accessToken;
    }

    const clientId = process.env.NEXAR_CLIENT_ID;
    const clientSecret = process.env.NEXAR_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error('Defina NEXAR_CLIENT_ID e NEXAR_CLIENT_SECRET no arquivo .env.');
    }

    const tokenResponse = await fetch('https://identity.nexar.com/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret
      })
    });

    if (!tokenResponse.ok) throw new Error(`${tokenResponse.status} ${tokenResponse.statusText}`);
    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token) throw new Error('A Nexar nao retornou access_token.');

    this.#accessToken = tokenData.access_token;
    return this.#accessToken;
  }
}
