import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

import { SupplierResult } from './suppliers/result.js';

export async function readPreview(filePath, maxRows = 8) {
  const matrix = await readXlsxFile(filePath);

  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = matrix[0].map((value, index) => cleanHeader(value, index));
  const rows = matrix.slice(1, maxRows + 1).map((row) => {
    return Object.fromEntries(headers.map((header, index) => [header, stringifyCell(row[index])]));
  });

  return { headers, rows };
}

export async function enrichWorkbook(filePath, partColumn, suppliers) {
  const matrix = await readXlsxFile(filePath);

  if (matrix.length === 0) {
    throw new Error('A planilha esta vazia.');
  }

  const headers = matrix[0].map((value, index) => cleanHeader(value, index));
  const partColumnIndex = headers.indexOf(partColumn);

  if (partColumnIndex === -1) {
    throw new Error(`Coluna nao encontrada: ${partColumn}`);
  }

  const supplierColumns = suppliers.flatMap((supplier) => {
    return new SupplierResult({ status: '' }).toColumns(supplier.key).map(([header]) => header);
  });

  const output = [headers.concat(supplierColumns)];
  const resultCache = new Map();

  for (const row of matrix.slice(1)) {
    const partNumber = stringifyCell(row[partColumnIndex]).trim();
    const enrichedValues = [];

    for (const supplier of suppliers) {
      const result = partNumber
        ? await searchWithCache(supplier, partNumber, resultCache)
        : new SupplierResult({
            status: 'empty_part_number',
            note: 'A coluna selecionada esta vazia nesta linha.'
          });

      enrichedValues.push(...result.toColumns(supplier.key).map(([, value]) => value));
    }

    output.push(headers.map((_header, index) => row[index] ?? '').concat(enrichedValues));
  }

  return writeXlsxFile(output.map((row) => row.map((value) => ({ value }))), { buffer: true });
}

async function searchWithCache(supplier, partNumber, resultCache) {
  const cacheKey = `${supplier.key}:${partNumber.toUpperCase()}`;
  if (!resultCache.has(cacheKey)) {
    resultCache.set(cacheKey, await supplier.search(partNumber));
  }

  return resultCache.get(cacheKey);
}

function cleanHeader(value, index) {
  const text = stringifyCell(value).trim();
  return text || `Column ${index + 1}`;
}

function stringifyCell(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && 'text' in value) return String(value.text);
  if (typeof value === 'object' && 'result' in value) return String(value.result ?? '');
  return String(value);
}
