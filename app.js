'use strict';

const $ = (selector) => document.querySelector(selector);
const form = $('#book-form');
const stage = $('#stage');
const example = {
  title: 'Il giardino segreto', author: 'Laboratorio Carta Studio', price: 990,
  description: 'Un quaderno da colorare con composizioni botaniche. Sfoglia le tavole di esempio e prova il percorso di pubblicazione.',
  cover: null, pages: [{ sample: 8, name: 'Rosone botanico' }, { sample: 13, name: 'Giardino circolare' }],
};
let data = { draft: structuredClone(example), review: null, published: null, orders: [] };
let db;
let writeQueue = Promise.resolve();
let page = 0;
let buying;
let previewUrls = [];
let catalogUrls = [];
let pdfDocument;
let previewRevision = 0;
const pdfLibrary = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const money = (cents) => (cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });

function el(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function button(label, action, quiet = true) {
  const element = el('button', label, quiet ? 'quiet' : '');
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('carta-studio-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('studio');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getState() {
  return new Promise((resolve, reject) => {
    const request = db.transaction('studio').objectStore('studio').get('state');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function persist() {
  const snapshot = structuredClone(data);
  writeQueue = writeQueue.catch(() => {}).then(() => new Promise((resolve, reject) => {
    const tx = db.transaction('studio', 'readwrite');
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    tx.objectStore('studio').put(snapshot, 'state');
  }));
  return writeQueue;
}

function status(message, target = '#studio-status') {
  $(target).textContent = message;
}

function save(message, target) {
  return persist().then(() => { if (message) status(message, target); })
    .catch(() => status('Salvataggio nel browser non riuscito. Controlla lo spazio disponibile.', target));
}

function resetUrls(urls) {
  urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
}

function assetUrl(file, urls) {
  const url = URL.createObjectURL(file);
  urls.push(url);
  return url;
}

function cover(book, urls) {
  const element = el('div', undefined, 'cover');
  if (book.cover) {
    element.classList.add('uploaded');
    const img = el('img');
    img.src = assetUrl(book.cover, urls);
    img.alt = 'Copertina di ' + book.title;
    element.append(img);
  } else {
    const ornament = el('span', '✿', 'ornament');
    ornament.setAttribute('aria-hidden', 'true');
    element.append(ornament, el('strong', book.title || 'Il tuo titolo'), el('small', book.author));
  }
  return element;
}

function drawing(petals) {
  const canvas = el('canvas');
  canvas.width = 1000;
  canvas.height = 1400;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#171a18';
  ctx.lineWidth = 5;
  ctx.translate(500, 700);
  for (const radius of [60, 110, 340, 380]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }
  for (let i = 0; i < petals; i++) {
    ctx.rotate(2 * Math.PI / petals);
    ctx.beginPath();
    ctx.moveTo(0, 110);
    ctx.bezierCurveTo(-105, 175, -75, 265, 0, 339);
    ctx.bezierCurveTo(75, 265, 105, 175, 0, 110);
    ctx.moveTo(0, 141);
    ctx.quadraticCurveTo(-35, 229, 0, 309);
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}

const samples = new Map(example.pages.map((item) => [item.sample, drawing(item.sample)]));

function pageImage(item, urls) {
  const img = el('img');
  img.alt = item.name;
  img.src = item.sample ? samples.get(item.sample) : assetUrl(item.file, urls);
  return img;
}

function openPreviewPdf(file) {
  if (pdfDocument?.file === file) return pdfDocument.ready;
  closePreviewPdf();
  const entry = { file, task: null };
  pdfDocument = entry;
  entry.ready = (async () => {
    const pdfjs = await import(pdfLibrary + 'build/pdf.mjs');
    const bytes = await file.arrayBuffer();
    if (pdfDocument !== entry) throw new Error('PDF sostituito');
    pdfjs.GlobalWorkerOptions.workerSrc = pdfLibrary + 'build/pdf.worker.mjs';
    entry.task = pdfjs.getDocument({
      data: bytes,
      cMapUrl: pdfLibrary + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: pdfLibrary + 'standard_fonts/',
      isEvalSupported: false,
    });
    return entry.task.promise;
  })().catch((error) => {
    if (pdfDocument === entry) closePreviewPdf();
    throw error;
  });
  return entry.ready;
}

function closePreviewPdf() {
  const task = pdfDocument?.task;
  pdfDocument = undefined;
  task?.destroy().catch(() => {});
}

async function renderPdfPage(item, revision) {
  const url = assetUrl(item.file, previewUrls);
  const link = el('a', 'Apri il PDF originale');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  const notice = el('p', 'Caricamento della pagina…');
  notice.setAttribute('role', 'status');
  const wrapper = el('div', undefined, 'pdf-frame');
  wrapper.append(notice, link);
  stage.replaceChildren(wrapper);
  try {
    const pdf = await openPreviewPdf(item.file);
    if (revision !== previewRevision) return;
    const pageNumber = Math.min(page, pdf.numPages);
    const pdfPage = await pdf.getPage(pageNumber);
    if (revision !== previewRevision) return;
    const original = pdfPage.getViewport({ scale: 1 });
    const width = Math.max(240, wrapper.clientWidth - 48);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(width * pixelRatio / original.width, 2000 / Math.max(original.width, original.height));
    const viewport = pdfPage.getViewport({ scale });
    const canvas = el('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    canvas.style.cssText = 'display:block;width:100%;height:auto;background:white';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Pagina ' + pageNumber + ' del PDF');
    await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (revision !== previewRevision) return;
    notice.replaceWith(canvas);
    $('#counter').textContent = 'Pagina ' + pageNumber + ' di ' + pdf.numPages;
    $('#next').disabled = pageNumber >= pdf.numPages;
  } catch {
    if (revision === previewRevision) {
      notice.textContent = 'Anteprima non disponibile. Puoi aprire il PDF originale.';
    }
  }
}

function renderPreview() {
  const revision = ++previewRevision;
  resetUrls(previewUrls);
  const draft = data.draft;
  const pdfItem = draft.pages[0]?.pdf ? draft.pages[0] : null;
  if (pdfDocument && pdfDocument.file !== pdfItem?.file) closePreviewPdf();
  page = Math.max(0, pdfItem ? page : Math.min(page, draft.pages.length));
  $('#prev').disabled = page === 0;
  $('#next').disabled = page >= draft.pages.length;
  $('#counter').textContent = page ? (pdfItem ? 'Interni PDF' : `Pagina ${page} di ${draft.pages.length}`) : 'Copertina';
  if (!page) {
    stage.replaceChildren(cover(draft, previewUrls));
    return;
  }
  if (pdfItem) {
    renderPdfPage(pdfItem, revision);
    return;
  }
  const item = draft.pages[page - 1];
  const sheet = el('div', undefined, 'sheet');
  sheet.append(pageImage(item, previewUrls));
  stage.replaceChildren(sheet);
}

function renderPages() {
  const items = data.draft.pages;
  $('#remove-cover').hidden = !data.draft.cover;
  $('#print').textContent = items[0]?.pdf ? 'Scarica PDF originale' : 'Stampa / salva PDF interni';
  $('#print').disabled = !items.length;
  $('#page-list').replaceChildren(...items.map((item, index) => {
    const row = el('li');
    const changeOrder = (offset) => {
      [items[index], items[index + offset]] = [items[index + offset], items[index]];
      page = index + offset + 1;
      renderPages();
      renderPreview();
      save();
    };
    const up = button('↑', () => changeOrder(-1));
    const down = button('↓', () => changeOrder(1));
    up.setAttribute('aria-label', 'Sposta su ' + item.name);
    down.setAttribute('aria-label', 'Sposta giù ' + item.name);
    up.disabled = index === 0;
    down.disabled = index === items.length - 1;
    row.append(el('span', item.name), up, down, button('Rimuovi', () => {
      items.splice(index, 1);
      if (item.pdf) page = 0;
      else if (page > index + 1) page--;
      renderPages();
      renderPreview();
      save();
    }));
    return row;
  }));
}


function encodeBackupFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      name: file.name,
      type: file.type,
      base64: reader.result.split(',')[1],
    });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function decodeBackupFile(asset, types) {
  if (!asset || typeof asset.name !== 'string' || !asset.name ||
      !types.includes(asset.type) || typeof asset.base64 !== 'string' ||
      asset.base64.length > 4 * Math.ceil(maxSize / 3)) {
    throw new Error('Allegato del backup non valido');
  }
  const decoded = atob(asset.base64);
  if (decoded.length > maxSize) throw new Error('Allegato troppo grande');
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return new File([bytes], asset.name, { type: asset.type });
}

async function makeBackup(draft) {
  const { title, author, description, price } = draft;
  return {
    format: 'carta-studio',
    version: 1,
    draft: {
      title, author, description, price,
      cover: draft.cover ? await encodeBackupFile(draft.cover) : null,
      pages: await Promise.all(draft.pages.map(async (item) => item.sample
        ? { name: item.name, sample: item.sample }
        : { name: item.name, file: await encodeBackupFile(item.file) })),
    },
  };
}

function readBackup(backup) {
  const draft = backup?.draft;
  if (backup?.format !== 'carta-studio' || backup.version !== 1 || !draft ||
      typeof draft.title !== 'string' || draft.title.length > 90 ||
      typeof draft.author !== 'string' || draft.author.length > 60 ||
      typeof draft.description !== 'string' || draft.description.length > 650 ||
      !(draft.price === null || Number.isSafeInteger(draft.price)) ||
      !Array.isArray(draft.pages)) {
    throw new Error('Formato del backup non valido');
  }
  const { title, author, description, price } = draft;
  const pages = draft.pages.map((item) => {
    if (!item || typeof item.name !== 'string') throw new Error('Pagina non valida');
    if (samples.has(item.sample)) return { name: item.name, sample: item.sample };
    const types = draft.pages.length === 1 ? [...imageTypes, 'application/pdf'] : imageTypes;
    const file = decodeBackupFile(item.file, types);
    return { name: item.name, file, pdf: file.type === 'application/pdf' };
  });
  return { title, author, description, price: price ?? 0, pages,
    cover: draft.cover === null ? null : decodeBackupFile(draft.cover, imageTypes) };
}

function addBackupControls() {
  const controls = el('div', undefined, 'actions');
  const input = el('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  const exportButton = button('Scarica backup', async () => {
    exportButton.disabled = true;
    try {
      const backup = await makeBackup(structuredClone(data.draft));
      const link = el('a');
      const urls = [];
      link.href = assetUrl(new Blob([JSON.stringify(backup)], { type: 'application/json' }), urls);
      link.download = 'carta-studio-progetto.json';
      link.click();
      setTimeout(() => resetUrls(urls), 30_000);
      status('Backup del progetto preparato.');
    } catch {
      status('Impossibile creare il backup del progetto.');
    } finally {
      exportButton.disabled = false;
    }
  });
  const importButton = button('Ripristina backup', () => input.click());
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    importButton.disabled = true;
    try {
      const draft = readBackup(JSON.parse(await file.text()));
      if (!window.confirm('Ripristinare la bozza, sostituendo quella aperta?')) return;
      data.draft = draft;
      page = 0;
      fillDraftForm();
      renderPages();
      renderPreview();
      await save('Progetto ripristinato dal backup.');
    } catch {
      status('Backup non leggibile. Scegli un file esportato da Carta Studio.');
    } finally {
      importButton.disabled = false;
    }
  });
  controls.append(exportButton, importButton, input);
  $('#studio-status').before(controls);
}

function fillDraftForm() {
  for (const key of ['title', 'author', 'price', 'description']) {
    form.elements[key].value = key === 'price' ? (data.draft.price / 100).toFixed(2) : data.draft[key];
  }
}

function syncForm() {
  const fields = form.elements;
  data.draft.title = fields.title.value.trim();
  data.draft.author = fields.author.value.trim();
  data.draft.description = fields.description.value.trim();
  data.draft.price = Math.round(Number(fields.price.value) * 100);
}

function renderShop() {
  resetUrls(catalogUrls);
  const review = $('#review');
  review.replaceChildren();
  if (data.review) {
    const card = el('section', undefined, 'panel review-card');
    card.append(el('h2', 'In revisione'), el('p', data.review.title), button('Approva e pubblica nella vetrina di prova', () => {
      data.published = data.review;
      data.review = null;
      renderShop();
      save('Scheda pubblicata nella vetrina di questo browser.', '#shop-status');
    }, false));
    review.append(card);
  }
  const books = data.published ? [data.published, example] : [example];
  $('#catalog').replaceChildren(...books.map((book) => {
    const card = el('article', undefined, 'panel catalog-card');
    const details = el('div');
    details.append(el('p', book === example ? 'Libro di esempio · Cartaceo' : 'Pubblicazione di prova · Cartaceo', 'hint'),
      el('h2', book.title), el('p', book.author), el('p', book.description),
      el('p', money(book.price)), button('Simula acquisto', () => openOrder(book), false));
    card.append(cover(book, catalogUrls), details);
    return card;
  }));
}

function openOrder(book) {
  buying = book;
  $('#order-form').reset();
  $('#order-book').textContent = book.title + ' · ' + money(book.price) + ' a copia';
  updateTotal();
  $('#checkout').showModal();
}

function updateTotal() {
  const quantity = $('#order-form').elements.quantity;
  $('#order-total').textContent = quantity.checkValidity() ? money(buying.price * Number(quantity.value)) : '—';
}

function renderOrders() {
  const wrapper = $('#order-list');
  wrapper.replaceChildren(el('h2', 'Cronologia'));
  if (!data.orders.length) wrapper.append(el('p', 'Non ci sono ancora ordini di prova.'));
  for (const order of data.orders) {
    const row = el('article', undefined, 'order');
    const details = el('div');
    details.append(el('h3', order.title), el('p', `Ordine ${order.id} · ${order.quantity} copie · ${new Date(order.date).toLocaleString('it-IT')}`, 'hint'));
    row.append(details, el('strong', money(order.total)));
    wrapper.append(row);
  }
}

function navigate() {
  const routes = ['studio', 'vetrina', 'ordini'];
  const requested = location.hash.slice(1);
  const active = routes.includes(requested) ? requested : 'studio';
  for (const id of routes) {
    const selected = id === active;
    document.getElementById(id).hidden = !selected;
    const link = $('nav a[href="#' + id + '"]');
    if (selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (active === 'vetrina') renderShop();
  if (active === 'ordini') renderOrders();
}

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxSize = 25 * 1024 * 1024;

async function start() {
  form.querySelectorAll('input,textarea,button').forEach((field) => { field.disabled = true; });
  try {
    db = await openDatabase();
    data = (await getState()) || data;
  } catch {
    status('Il browser non consente il salvataggio locale. Apri l’app in una scheda con IndexedDB attivo.');
    return;
  }
  form.querySelectorAll('input,textarea,button').forEach((field) => { field.disabled = false; });
  fillDraftForm();
  addBackupControls();
  form.addEventListener('input', (event) => {
    if (event.target.type === 'file') return;
    syncForm();
    if (!page) renderPreview();
    save();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    syncForm();
    if (!data.draft.title || !data.draft.author || !data.draft.description || !data.draft.pages.length) {
      status('Compila la scheda e aggiungi almeno una pagina prima di inviarla.');
      return;
    }
    data.review = structuredClone(data.draft);
    save('Bozza inviata. Apri Vetrina per approvare la pubblicazione di prova.');
  });
  $('#cover-input').addEventListener('change', (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    if (!imageTypes.includes(file.type) || file.size > maxSize) {
      status('Scegli una copertina JPG, PNG o WebP fino a 25 MB.');
      return;
    }
    data.draft.cover = file;
    page = 0;
    renderPreview();
    renderPages();
    save('Copertina caricata.');
  });
  $('#remove-cover').addEventListener('click', () => {
    data.draft.cover = null;
    renderPreview();
    renderPages();
    save('Copertina caricata rimossa.');
  });
  $('#pages-input').addEventListener('change', (event) => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    const isPdf = files.length === 1 && files[0].type === 'application/pdf';
    if (files.some((file) => file.size > maxSize || (!isPdf && !imageTypes.includes(file.type)))) {
      status('Scegli un solo PDF oppure immagini JPG, PNG o WebP, fino a 25 MB per file.');
      return;
    }
    const items = files.map((file) => ({ name: file.name, file, pdf: isPdf }));
    const current = data.draft.pages;
    const replace = isPdf || current[0]?.pdf || current.every((item) => item.sample);
    if (replace && current.some((item) => item.file) && !window.confirm('Sostituire gli interni caricati?')) return;
    data.draft.pages = replace ? items : [...current, ...items];
    page = 1;
    renderPages();
    renderPreview();
    save('Interni caricati.');
  });
  $('#prev').addEventListener('click', () => { page--; renderPreview(); });
  $('#next').addEventListener('click', () => { page++; renderPreview(); });
  $('#print').addEventListener('click', async () => {
    const items = data.draft.pages;
    const urls = [];
    if (items[0]?.pdf) {
      const link = el('a');
      link.href = assetUrl(items[0].file, urls);
      link.download = items[0].name;
      link.click();
      setTimeout(() => resetUrls(urls), 30_000);
      return;
    }
    const printButton = $('#print');
    const container = $('#print-pages');
    printButton.disabled = true;
    try {
      const images = items.map((item) => pageImage(item, urls));
      await Promise.all(images.map((img) => img.decode()));
      container.replaceChildren(...images.map((img) => {
        const sheet = el('div', undefined, 'print-sheet');
        sheet.append(img);
        return sheet;
      }));
      window.print();
    } catch {
      status('Una tavola non si apre. Sostituiscila prima di esportare.');
    } finally {
      container.replaceChildren();
      resetUrls(urls);
      printButton.disabled = !data.draft.pages.length;
    }
  });
  $('#cancel').addEventListener('click', () => $('#checkout').close());
  $('#order-form').addEventListener('input', updateTotal);
  $('#order-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = event.submitter;
    submit.disabled = true;
    const quantity = Number(event.currentTarget.elements.quantity.value);
    const order = { id: crypto.randomUUID().slice(0, 8), title: buying.title, quantity,
      total: buying.price * quantity, date: new Date().toISOString() };
    data.orders.unshift(order);
    try {
      await persist();
      $('#checkout').close();
      location.hash = 'ordini';
    } catch {
      data.orders = data.orders.filter((item) => item !== order);
      $('#checkout').close();
      status('Ordine di prova non salvato. Riprova.', '#shop-status');
    } finally {
      submit.disabled = false;
    }
  });
  renderPages();
  renderPreview();
  navigate();
  window.addEventListener('hashchange', navigate);
}

start();
