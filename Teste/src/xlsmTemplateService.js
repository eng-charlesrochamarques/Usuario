import AdmZip from 'adm-zip';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';

import { getUnitPriceForQuantity, normalizeNumber } from './suppliers/result.js';
import { NexarSupplier } from './suppliers/nexar.js';

const SHEET_NAME = 'einkauf';
const START_ROW = 11;
const READ_COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const PRICE_COLUMN = 'L';
const QUANTITY_COLUMN = 'J';
const DISTRIBUTOR_COLUMN = 'R';
const ORDER_NUMBER_COLUMN = 'S';
const DIAGNOSTIC_COLUMN = 'Y';
const MAX_EMPTY_ROWS = 25;
const SUPPLIER_LABELS = {
  digikey: 'Digi-Key',
  mouser: 'Mouser',
  octopart: 'Octopart',
  tme: 'TME'
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: false
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: false,
  suppressEmptyNode: false
});

export function readEinkaufPreview(filePath, maxRows = 12) {
  const context = openWorkbook(filePath);
  const rows = extractRows(context, maxRows);
  const columnLabels = readColumnLabels(context);

  return {
    templateMode: 'einkauf-xlsm',
    preferredPartColumn: 'H',
    columnLabels,
    headers: READ_COLUMNS,
    rows: rows.map((row) => Object.fromEntries(READ_COLUMNS.map((column) => [column, row[column] || ''])))
  };
}

export async function enrichEinkaufTemplate(filePath, partColumn, suppliers = [new NexarSupplier()]) {
  const context = openWorkbook(filePath);
  const sheetData = asArray(context.sheetXml.worksheet.sheetData.row);
  const rowByNumber = new Map(sheetData.map((row) => [Number(row['@_r']), row]));
  const activeSuppliers = suppliers.length ? suppliers : [new NexarSupplier()];
  const resultCache = new Map();
  setInlineString(
    ensureRow(context.sheetXml, rowByNumber, 10),
    DIAGNOSTIC_COLUMN,
    10,
    'Supplier Diagnose'
  );

  let emptyRows = 0;

  for (let rowNumber = START_ROW; rowNumber <= context.maxRow + MAX_EMPTY_ROWS; rowNumber += 1) {
    const row = rowByNumber.get(rowNumber);
    const values = readRowValues(row, context.sharedStrings);
    const hasInput = READ_COLUMNS.some((column) => String(values[column] || '').trim());

    if (!hasInput) {
      emptyRows += 1;
      if (emptyRows >= MAX_EMPTY_ROWS) break;
      continue;
    }

    emptyRows = 0;
    const partNumber = String(values[partColumn] || '').trim();
    const targetRow = ensureRow(context.sheetXml, rowByNumber, rowNumber);

    if (!partNumber) {
      setInlineString(targetRow, DIAGNOSTIC_COLUMN, rowNumber, 'Part number vazio');
      continue;
    }

    const quantity = parseQuantity(values[QUANTITY_COLUMN]);
    const { result, supplier, unitPrice, diagnostics } = await searchBestQuote(activeSuppliers, partNumber, quantity, resultCache);
    if (result?.status === 'ok') {
      const supplierLabel = getSupplierLabel(supplier);
      setCellValue(targetRow, PRICE_COLUMN, rowNumber, unitPrice);
      setInlineString(targetRow, DISTRIBUTOR_COLUMN, rowNumber, supplierLabel);
      setInlineString(targetRow, ORDER_NUMBER_COLUMN, rowNumber, result.orderNumber || result.mpn || '');
      setInlineString(targetRow, DIAGNOSTIC_COLUMN, rowNumber, '');
    } else {
      setInlineString(targetRow, DIAGNOSTIC_COLUMN, rowNumber, diagnostics.join(' | '));
    }
  }

  sortSheetRows(context.sheetXml);
  markWorkbookForRecalculation(context.workbookXml);
  const updatedXml = builder.build(context.sheetXml);
  const updatedWorkbookXml = builder.build(context.workbookXml);
  context.zip.updateFile(context.sheetPath, Buffer.from(updatedXml, 'utf8'));
  context.zip.updateFile('xl/workbook.xml', Buffer.from(updatedWorkbookXml, 'utf8'));
  return context.zip.toBuffer();
}

async function searchBestQuote(suppliers, partNumber, quantity, resultCache) {
  const diagnostics = [];
  const quotes = [];

  for (const supplier of suppliers) {
    const result = await searchWithCache(supplier, partNumber, resultCache);
    const supplierLabel = getSupplierLabel(supplier);

    if (result.status === 'ok') {
      const unitPrice = getUnitPriceForQuantity(result, quantity);
      if (unitPrice !== null) {
        quotes.push({ result, supplier, supplierLabel, unitPrice });
        continue;
      }
    }

    const status = result.status === 'ok' ? 'sem preco' : result.status;
    const message = result.note ? `${status}: ${result.note}` : status;
    diagnostics.push(`${supplierLabel}: ${message}`);
  }

  const preferredCurrency = process.env.QUOTE_CURRENCY || process.env.TME_CURRENCY || 'EUR';
  const preferredQuotes = quotes.filter((quote) => {
    return String(quote.result.currency || '').toUpperCase() === preferredCurrency.toUpperCase();
  });
  const comparableQuotes = preferredQuotes.length ? preferredQuotes : quotes;
  const bestQuote = comparableQuotes.sort((left, right) => left.unitPrice - right.unitPrice)[0];

  if (bestQuote) {
    if (!preferredQuotes.length && quotes.length > 1) {
      diagnostics.push(`Comparacao feita em moeda disponivel: ${bestQuote.result.currency || 'sem moeda'}`);
    }

    return { ...bestQuote, diagnostics };
  }

  return { result: null, supplier: null, unitPrice: null, diagnostics };
}

async function searchWithCache(supplier, partNumber, resultCache) {
  const cacheKey = `${supplier.key}:${partNumber.toUpperCase()}`;
  if (!resultCache.has(cacheKey)) {
    resultCache.set(cacheKey, await supplier.search(partNumber));
  }

  return resultCache.get(cacheKey);
}

function getSupplierLabel(supplier) {
  return SUPPLIER_LABELS[supplier?.key] || supplier?.key || 'Fornecedor';
}

function parseQuantity(value) {
  return normalizeNumber(value) || 1;
}

function openWorkbook(filePath) {
  const zip = new AdmZip(filePath);
  const workbookXml = parseZipXml(zip, 'xl/workbook.xml');
  const relsXml = parseZipXml(zip, 'xl/_rels/workbook.xml.rels');
  const sheet = findSheet(workbookXml, SHEET_NAME);
  const sheetRel = findRelationship(relsXml, sheet['@_r:id']);
  const sheetPath = normalizeWorkbookTarget(sheetRel['@_Target']);
  const sheetXml = parseZipXml(zip, sheetPath);
  const sharedStrings = readSharedStrings(zip);
  const maxRow = Math.max(...asArray(sheetXml.worksheet.sheetData.row).map((row) => Number(row['@_r']) || 0), START_ROW);

  return { zip, workbookXml, sheetPath, sheetXml, sharedStrings, maxRow };
}

function markWorkbookForRecalculation(workbookXml) {
  workbookXml.workbook.calcPr = {
    ...(workbookXml.workbook.calcPr || {}),
    '@_calcMode': 'auto',
    '@_fullCalcOnLoad': '1',
    '@_forceFullCalc': '1',
    '@_calcId': '0'
  };
}

function extractRows(context, maxRows) {
  const rows = [];
  const rowByNumber = new Map(asArray(context.sheetXml.worksheet.sheetData.row).map((row) => [Number(row['@_r']), row]));

  for (let rowNumber = START_ROW; rowNumber < START_ROW + maxRows; rowNumber += 1) {
    const values = readRowValues(rowByNumber.get(rowNumber), context.sharedStrings);
    rows.push(Object.fromEntries(READ_COLUMNS.map((column) => [column, values[column] || ''])));
  }

  return rows;
}

function readColumnLabels(context) {
  const rowByNumber = new Map(asArray(context.sheetXml.worksheet.sheetData.row).map((row) => [Number(row['@_r']), row]));
  const labels = readRowValues(rowByNumber.get(10), context.sharedStrings);
  return Object.fromEntries(READ_COLUMNS.map((column) => [column, `${column} - ${labels[column] || column}`]));
}

function readRowValues(row, sharedStrings) {
  const values = {};
  if (!row) return values;

  for (const cell of asArray(row.c)) {
    const reference = cell['@_r'] || '';
    const column = reference.replace(/\d+/g, '');
    values[column] = getCellValue(cell, sharedStrings);
  }

  return values;
}

function getCellValue(cell, sharedStrings) {
  if (!cell) return '';
  if (cell['@_t'] === 's') return normalizeExcelText(sharedStrings[Number(cell.v)] || '');
  if (cell['@_t'] === 'inlineStr') return getInlineText(cell.is);
  return normalizeExcelText(cell.v ?? '');
}

function getInlineText(inlineString) {
  if (!inlineString) return '';
  return normalizeExcelText(inlineString.t ?? '');
}

function ensureRow(sheetXml, rowByNumber, rowNumber) {
  let row = rowByNumber.get(rowNumber);
  if (row) return row;

  row = { '@_r': rowNumber, c: [] };
  const rows = asArray(sheetXml.worksheet.sheetData.row);
  rows.push(row);
  sheetXml.worksheet.sheetData.row = rows;
  rowByNumber.set(rowNumber, row);
  return row;
}

function setCellValue(row, column, rowNumber, value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    setNumericCell(row, column, rowNumber, value);
    return;
  }

  setInlineString(row, column, rowNumber, String(value ?? ''));
}

function setNumericCell(row, column, rowNumber, value) {
  const cell = ensureCell(row, column, rowNumber);
  delete cell['@_t'];
  delete cell.is;
  cell.v = value;
}

function setInlineString(row, column, rowNumber, value) {
  const cell = ensureCell(row, column, rowNumber);
  cell['@_t'] = 'inlineStr';
  delete cell.v;
  cell.is = { t: String(value ?? '') };
}

function ensureCell(row, column, rowNumber) {
  const reference = `${column}${rowNumber}`;
  const cells = asArray(row.c);
  let cell = cells.find((candidate) => candidate['@_r'] === reference);

  if (!cell) {
    cell = { '@_r': reference };
    cells.push(cell);
    row.c = cells;
  }

  row.c = cells.sort((left, right) => columnIndex(left['@_r']) - columnIndex(right['@_r']));
  return cell;
}

function parseZipXml(zip, entryName) {
  const entry = zip.getEntry(entryName);
  if (!entry) throw new Error(`Arquivo interno nao encontrado: ${entryName}`);
  return parser.parse(entry.getData().toString('utf8'));
}

function readSharedStrings(zip) {
  const entry = zip.getEntry('xl/sharedStrings.xml');
  if (!entry) return [];

  const xml = parser.parse(entry.getData().toString('utf8'));
  return asArray(xml.sst.si).map((item) => {
    if (item.t) return normalizeExcelText(item.t);
    return asArray(item.r).map((run) => normalizeExcelText(run.t || '')).join('');
  });
}

function findSheet(workbookXml, name) {
  const sheet = asArray(workbookXml.workbook.sheets.sheet).find((item) => {
    return String(item['@_name']).toLowerCase() === name.toLowerCase();
  });

  if (!sheet) throw new Error(`Aba nao encontrada: ${name}`);
  return sheet;
}

function findRelationship(relsXml, id) {
  const relationship = asArray(relsXml.Relationships.Relationship).find((item) => item['@_Id'] === id);
  if (!relationship) throw new Error(`Relacionamento da aba nao encontrado: ${id}`);
  return relationship;
}

function normalizeWorkbookTarget(target) {
  const clean = String(target).replace(/^\/+/, '');
  return clean.startsWith('xl/') ? clean : `xl/${clean}`;
}

function sortSheetRows(sheetXml) {
  sheetXml.worksheet.sheetData.row = asArray(sheetXml.worksheet.sheetData.row).sort((left, right) => {
    return Number(left['@_r']) - Number(right['@_r']);
  });
}

function columnIndex(cellReference) {
  const column = String(cellReference).replace(/\d+/g, '');
  return column.split('').reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0);
}

function normalizeExcelText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return value;
  if ('#text' in value) return value['#text'];
  if ('text' in value) return value.text;
  if ('result' in value) return value.result ?? '';
  if (Array.isArray(value)) return value.map(normalizeExcelText).join('');
  return Object.values(value).map(normalizeExcelText).join('');
}

function asArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}
