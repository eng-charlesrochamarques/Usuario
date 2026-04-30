import crypto from 'node:crypto';

import { SupplierResult } from './result.js';

const API_BASE_URL = 'https://api.tme.eu';
const DEFAULT_COUNTRY = 'DE';
const DEFAULT_LANGUAGE = 'EN';
const DEFAULT_CURRENCY = 'EUR';

export class TmeSupplier {
  key = 'tme';

  async search(partNumber) {
    const token = process.env.TME_TOKEN;
    const appSecret = process.env.TME_APPLICATION_SECRET;

    if (!token || !appSecret) {
      return new SupplierResult({
        status: 'missing_credentials',
        note: 'Defina TME_TOKEN e TME_APPLICATION_SECRET no arquivo .env.'
      });
    }

    try {
      const searchData = await this.#searchProducts(partNumber);

      const product = selectBestProduct(searchData?.ProductList || [], partNumber);
      if (!product) return new SupplierResult({ status: 'not_found' });

      const priceStockData = await this.#call('Products/GetPricesAndStocks', {
        SymbolList: [product.Symbol]
      });
      const pricedProduct = priceStockData?.ProductList?.[0] || {};
      const firstPrice = pricedProduct.PriceList?.[0] || {};

      return new SupplierResult({
        status: 'ok',
        mpn: product.OriginalSymbol || product.Symbol,
        manufacturer: product.Producer,
        availability: pricedProduct.Amount ?? '',
        currency: priceStockData?.Currency || process.env.TME_CURRENCY || DEFAULT_CURRENCY,
        unitPrice: firstPrice.PriceValue ?? '',
        minOrderQty: product.MinAmount,
        orderNumber: product.Symbol,
        productUrl: normalizeUrl(product.ProductInformationPage),
        priceBreaks: pricedProduct.PriceList?.map((priceBreak) => ({
          quantity: priceBreak.Amount,
          price: priceBreak.PriceValue,
          currency: priceStockData?.Currency || process.env.TME_CURRENCY || DEFAULT_CURRENCY
        })) || []
      });
    } catch (error) {
      return new SupplierResult({ status: 'api_error', note: error.message });
    }
  }

  async #searchProducts(partNumber) {
    const withStock = await this.#call('Products/Search', {
      SearchPlain: partNumber,
      SearchPage: 1,
      SearchWithStock: true
    });

    if (withStock?.ProductList?.length) return withStock;

    return this.#call('Products/Search', {
      SearchPlain: partNumber,
      SearchPage: 1,
      SearchWithStock: false
    });
  }

  async #call(action, params = {}) {
    const url = `${API_BASE_URL}/${action}.json`;
    const requestParams = {
      Token: process.env.TME_TOKEN,
      Country: process.env.TME_COUNTRY || DEFAULT_COUNTRY,
      Language: process.env.TME_LANGUAGE || DEFAULT_LANGUAGE,
      ...params
    };

    if (action === 'Products/GetPricesAndStocks') {
      requestParams.Currency = process.env.TME_CURRENCY || DEFAULT_CURRENCY;
    }

    const flatParams = flattenParams(requestParams);
    const signature = signRequest(url, flatParams, process.env.TME_APPLICATION_SECRET);
    flatParams.push(['ApiSignature', signature]);

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode(flatParams)
    });

    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);

    const payload = await response.json();
    if (payload.Status !== 'OK') {
      throw new Error(payload.Error || payload.Status || 'Resposta inesperada da TME.');
    }

    return payload.Data;
  }
}

function selectBestProduct(products, partNumber) {
  const normalizedPart = normalizePart(partNumber);
  return products.find((product) => {
    return [product.Symbol, product.OriginalSymbol, product.CustomerSymbol].some((value) => {
      return normalizePart(value) === normalizedPart;
    });
  }) || products[0];
}

function signRequest(url, flatParams, appSecret) {
  const signatureBase = [
    'POST',
    percentEncode(url),
    percentEncode(normalizeParams(flatParams))
  ].join('&');

  return crypto.createHmac('sha1', appSecret).update(signatureBase).digest('base64');
}

function normalizeParams(flatParams) {
  return [...flatParams]
    .map(([key, value]) => [percentEncode(key), percentEncode(value)])
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
      return leftKey === rightKey ? leftValue.localeCompare(rightValue) : leftKey.localeCompare(rightKey);
    })
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

function flattenParams(params) {
  const pairs = [];

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => pairs.push([`${key}[${index}]`, item]));
    } else {
      pairs.push([key, value]);
    }
  }

  return pairs;
}

function formEncode(flatParams) {
  return flatParams.map(([key, value]) => `${percentEncode(key)}=${percentEncode(value)}`).join('&');
}

function percentEncode(value) {
  return encodeURIComponent(String(value ?? ''))
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function normalizePart(value) {
  return String(value || '').replace(/[\s_-]+/g, '').toUpperCase();
}

function normalizeUrl(value) {
  const url = String(value || '');
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}
