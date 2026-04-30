import 'dotenv/config';

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { enrichWorkbook, readPreview } from './src/excelService.js';
import { getSuppliers } from './src/suppliers/index.js';
import { enrichEinkaufTemplate, readEinkaufPreview } from './src/xlsmTemplateService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 3000);
const upload = multer({
  dest: path.join(__dirname, 'uploads'),
  limits: { fileSize: 15 * 1024 * 1024 }
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (_request, response) => {
  response.json({ ok: true });
});

app.post('/api/preview', upload.single('file'), async (request, response) => {
  try {
    if (!request.file) {
      response.status(400).json({ error: 'Envie um arquivo .xlsx.' });
      return;
    }

    const extension = path.extname(request.file.originalname).toLowerCase();
    if (!['.xlsx', '.xlsm'].includes(extension)) {
      response.status(400).json({ error: 'Envie um arquivo .xlsx ou .xlsm.' });
      return;
    }

    const preview = extension === '.xlsm'
      ? readEinkaufPreview(request.file.path)
      : await readPreview(request.file.path);
    response.json({
      fileId: request.file.filename,
      filename: request.file.originalname,
      ...preview
    });
  } catch (error) {
    response.status(500).json({ error: `Nao consegui ler a planilha: ${error.message}` });
  }
});

app.post('/api/enrich', async (request, response) => {
  try {
    const { fileId, filename, partColumn, suppliers } = request.body;
    const selectedSuppliers = Array.isArray(suppliers) ? suppliers : [suppliers].filter(Boolean);

    if (!fileId || !partColumn || selectedSuppliers.length === 0) {
      response.status(400).json({ error: 'Arquivo, coluna e fornecedores sao obrigatorios.' });
      return;
    }

    const filePath = path.join(__dirname, 'uploads', path.basename(fileId));
    const safeName = String(filename || 'componentes.xlsx').replace(/[^\w.-]+/g, '_');
    const isXlsm = String(filename || '').toLowerCase().endsWith('.xlsm');
    const supplierClients = getSuppliers(selectedSuppliers);
    const workbookBuffer = isXlsm
      ? await enrichEinkaufTemplate(filePath, partColumn, supplierClients)
      : await enrichWorkbook(filePath, partColumn, supplierClients);

    response.setHeader(
      'Content-Type',
      isXlsm
        ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    response.setHeader('Content-Disposition', `attachment; filename="cotado_${safeName}"`);
    response.send(workbookBuffer);
  } catch (error) {
    response.status(500).json({ error: `Falha ao preencher a planilha: ${error.message}` });
  }
});

app.listen(port, '127.0.0.1', () => {
  console.log(`Cotador JS rodando em http://127.0.0.1:${port}`);
});
