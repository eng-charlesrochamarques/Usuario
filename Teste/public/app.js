const uploadForm = document.querySelector('#uploadForm');
const enrichForm = document.querySelector('#enrichForm');
const statusBox = document.querySelector('#status');
const partColumn = document.querySelector('#partColumn');
const previewTitle = document.querySelector('#previewTitle');
const previewEmpty = document.querySelector('#previewEmpty');
const tableWrap = document.querySelector('#tableWrap');
const previewTable = document.querySelector('#previewTable');

uploadForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus('Lendo planilha...');

  const formData = new FormData(uploadForm);
  const response = await fetch('/api/preview', { method: 'POST', body: formData });
  const payload = await response.json();

  if (!response.ok) {
    setStatus(payload.error || 'Falha no upload', true);
    return;
  }

  document.querySelector('#fileId').value = payload.fileId;
  document.querySelector('#filename').value = payload.filename;
  previewTitle.textContent = payload.filename;
  renderColumnOptions(payload.headers, payload.columnLabels, payload.preferredPartColumn);
  applyTemplateMode(payload.templateMode);
  renderTable(payload.headers, payload.rows, payload.columnLabels);
  enrichForm.hidden = false;
  setStatus('Preview carregado');
});

enrichForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus('Consultando fornecedores...');

  const formData = new FormData(enrichForm);
  const response = await fetch('/api/enrich', { method: 'POST', body: new URLSearchParams(formData) });

  if (!response.ok) {
    const payload = await response.json();
    setStatus(payload.error || 'Falha na cotacao', true);
    return;
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = disposition.match(/filename="(.+)"/)?.[1] || 'cotado_componentes.xlsx';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  setStatus('Arquivo gerado');
});

function renderColumnOptions(headers, columnLabels = {}, preferredPartColumn = '') {
  partColumn.replaceChildren(
    ...headers.map((header) => {
      const option = document.createElement('option');
      option.value = header;
      option.textContent = columnLabels[header] || header;
      option.selected = header === preferredPartColumn;
      return option;
    })
  );
}

function applyTemplateMode(templateMode) {
  const isEinkaufTemplate = templateMode === 'einkauf-xlsm';
  document.querySelectorAll('.optional-supplier').forEach((item) => {
    item.hidden = false;
    const input = item.querySelector('input');
    input.checked = true;
  });

  if (isEinkaufTemplate) {
    document.querySelector('input[name="suppliers"][value="mouser"]').checked = false;
    document.querySelector('input[name="suppliers"][value="octopart"]').checked = true;
    document.querySelector('input[name="suppliers"][value="digikey"]').checked = true;
    document.querySelector('input[name="suppliers"][value="tme"]').checked = true;
    setStatus('Template einkauf: preenchera L, R e S com Octopart, Digi-Key e TME');
  } else {
    document.querySelector('input[name="suppliers"][value="mouser"]').checked = true;
  }
}

function renderTable(headers, rows, columnLabels = {}) {
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  headRow.append(...headers.map((header) => createCell('th', columnLabels[header] || header)));
  head.append(headRow);

  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    tr.append(...headers.map((header) => createCell('td', row[header] || '')));
    body.append(tr);
  }

  previewTable.replaceChildren(head, body);
  previewEmpty.hidden = true;
  tableWrap.hidden = false;
}

function createCell(tag, text) {
  const cell = document.createElement(tag);
  cell.textContent = text;
  return cell;
}

function setStatus(message, isError = false) {
  statusBox.textContent = message;
  statusBox.dataset.error = String(isError);
}
