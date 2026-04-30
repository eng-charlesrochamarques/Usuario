import { DigiKeySupplier } from './digikey.js';
import { MouserSupplier } from './mouser.js';
import { NexarSupplier } from './nexar.js';
import { SupplierResult } from './result.js';
import { TmeSupplier } from './tme.js';

const suppliers = {
  mouser: () => new MouserSupplier(),
  octopart: () => new NexarSupplier(),
  digikey: () => new DigiKeySupplier(),
  tme: () => new TmeSupplier()
};

export function getSuppliers(selectedKeys) {
  return selectedKeys.filter((key) => suppliers[key]).map((key) => withRequestLimit(suppliers[key]()));
}

function withRequestLimit(supplier) {
  const limit = Number.parseInt(process.env[`SUPPLIER_LIMIT_${supplier.key.toUpperCase()}`] || '', 10);
  if (!Number.isFinite(limit) || limit <= 0) return supplier;

  let used = 0;
  return {
    key: supplier.key,
    async search(partNumber) {
      if (used >= limit) {
        return new SupplierResult({
          status: 'limit_reached',
          note: `Limite local desta execucao atingido: ${limit}.`
        });
      }

      used += 1;
      return supplier.search(partNumber);
    }
  };
}
