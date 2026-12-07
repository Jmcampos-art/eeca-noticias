import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getDatabase, ref, onValue, get, push, set, update, remove, serverTimestamp, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyAby13tCc63SqtVwk5LgEjSQNe6cCCcIK',
  authDomain: 'eeca-noticia-97e28.firebaseapp.com',
  databaseURL: 'https://eeca-noticia-97e28-default-rtdb.firebaseio.com',
  projectId: 'eeca-noticia-97e28',
  storageBucket: 'eeca-noticia-97e28.firebasestorage.app',
  messagingSenderId: '623154593813',
  appId: '1:623154593813:web:199907b1b9f38f8bc28e1c'
});

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const storage = getStorage(app);
const state = { news: [], user: null, role: 'visitor', commentsStop: null, adminStops: [], authTransition: false };
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const ADMIN_ROLES = new Set(['admin', 'diretor']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function toast(message, type = 'info') {
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.setAttribute('role', type === 'error' ? 'alert' : 'status');
  item.textContent = message;
  $('#toastRegion').append(item);
  setTimeout(() => item.remove(), 4800);
}

function setBusy(form, busy, text = 'Enviando…') {
  const button = $('button[type="submit"]', form);
  if (!button) return;
  if (busy) button.dataset.label = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? text : (button.dataset.label || button.textContent);
}

function normalizeText(value, max = 10000) {
  return String(value ?? '').trim().replace(/\r\n/g, '\n').slice(0, max);
}

function formatDate(value, withTime = false) {
  const date = typeof value === 'number' ? new Date(value) : new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return 'Data não informada';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}) }).format(date);
}

function timestamp(value) {
  if (typeof value === 'number') return value;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function safeImageUrl(value) {
  try {
    const url = new URL(value, location.href);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function imagePlaceholder() {
  const placeholder = document.createElement('div');
  placeholder.className = 'news-image-placeholder';
  placeholder.setAttribute('aria-hidden', 'true');
  placeholder.textContent = '🏫';
  return placeholder;
}

function validateImage(file) {
  if (!file || file.size === 0) return;
  if (!IMAGE_TYPES.has(file.type)) throw new Error('Use uma imagem JPG, PNG ou WebP.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('A imagem deve ter no máximo 5 MB.');
}

function fileName(file) {
  const extension = file.type.split('/')[1].replace('jpeg', 'jpg');
  return `${crypto.randomUUID()}.${extension}`;
}

async function uploadImage(file, folder) {
  if (!file || file.size === 0) return { url: '', path: '' };
  validateImage(file);
  if (!state.user) throw new Error('Sessão indisponível. Recarregue a página.');
  const path = `${folder}/${state.user.uid}/${fileName(file)}`;
  const target = storageRef(storage, path);
  await uploadBytes(target, file, { contentType: file.type, cacheControl: 'public,max-age=31536000,immutable' });
  return { url: await getDownloadURL(target), path };
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog && !dialog.open) dialog.showModal();
}

function closeDialog(dialog) {
  if (dialog?.open) dialog.close();
}

function initializeShell() {
  // 1. DATA NO TOPO
  const dateEl = document.getElementById('currentDate');
  if (dateEl) {
    dateEl.textContent = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
  }

  $('#currentYear').textContent = new Date().getFullYear();
  const savedTheme = localStorage.getItem('eeca-theme');
  if (savedTheme === 'dark' || (!savedTheme && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.dataset.theme = 'dark';
  $('#themeToggle').textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
  $('#themeToggle').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('eeca-theme', dark ? 'dark' : 'light');
    $('#themeToggle').textContent = dark ? '☀' : '☾';
  });
  $('#menuButton').addEventListener('click', () => {
    const menu = $('#mobileNav');
    menu.hidden = !menu.hidden;
    $('#menuButton').setAttribute('aria-expanded', String(!menu.hidden));
  });
  $$('#mobileNav a').forEach(link => link.addEventListener('click', () => { $('#mobileNav').hidden = true; $('#menuButton').setAttribute('aria-expanded', 'false'); }));
  $$('[data-open]').forEach(button => button.addEventListener('click', () => openDialog(button.dataset.open)));
  $$('.dialog').forEach(dialog => {
    $('[data-close]', dialog)?.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('click', event => { if (event.target === dialog) closeDialog(dialog); });
  });
  $$('textarea[maxlength]').forEach(area => area.addEventListener('input', () => { const output = document.querySelector(`[data-count="${area.name}"]`); if (output) output.value = area.value.length; }));
  $('#newsSearch').addEventListener('input', renderNews);
  $('#loginButton').addEventListener('click', () => ADMIN_ROLES.has(state.role) ? openAdmin() : openDialog('loginDialog'));
  $('#logoutButton').addEventListener('click', logoutAdmin);
  $('#loginForm').addEventListener('submit', loginAdmin);
  $('#feedbackForm').addEventListener('submit', submitFeedback);
  $('#radioForm').addEventListener('submit', submitRadioRequest);
  $('#newsForm').addEventListener('submit', publishNews);
  $$('.admin-tabs [data-tab]').forEach(tab => tab.addEventListener('click', () => switchAdminTab(tab.dataset.tab)));
}

function updateIdentity() {
  const admin = ADMIN_ROLES.has(state.role);
  $('#loginButton').textContent = admin ? 'Painel' : 'Equipe';
  $('#adminIdentity').textContent = admin && state.user ? `${state.user.email || 'Conta institucional'} • ${state.role}` : '';
}

onAuthStateChanged(auth, async user => {
  state.user = user;
  state.role = 'visitor';
  if (user && !user.isAnonymous) {
    try {
      const token = await user.getIdTokenResult(true);
      state.role = ADMIN_ROLES.has(token.claims.role) ? token.claims.role : 'visitor';
    } catch (error) { console.error('Não foi possível carregar o perfil.', error); }
  }
  updateIdentity();
  if (!user && !state.authTransition) {
    try { await signInAnonymously(auth); }
    catch { showConnectionNotice('Os formulários estão temporariamente indisponíveis. A navegação pública continua funcionando.'); }
  }
});

function showConnectionNotice(message) {
  const notice = $('#connectionNotice');
  notice.textContent = message;
  notice.hidden = false;
}

function loadNews() {
  onValue(query(ref(db, 'noticias'), limitToLast(60)), snapshot => {
    const value = snapshot.val() || {};
    state.news = Object.entries(value).map(([id, item]) => ({ id, ...item })).sort((a, b) => timestamp(b.data) - timestamp(a.data));
    const countEl = $('#newsCount');
    if (countEl) countEl.textContent = state.news.length;
    $('#newsGrid').setAttribute('aria-busy', 'false');
    $('#connectionNotice').hidden = true;
    renderNews();
  }, error => {
    console.error('Falha ao carregar notícias.', error);
    state.news = [];
    $('#newsGrid').setAttribute('aria-busy', 'false');
    renderNews();
    showConnectionNotice('O conteúdo ao vivo está indisponível. A configuração segura do Firebase precisa ser concluída.');
  });
}

function renderNews() {
  const grid = $('#newsGrid');
  const mainHeadline = $('#mainHeadline');
  const secondaryList = $('#secondaryNewsList');
  const term = $('#newsSearch').value.trim().toLocaleLowerCase('pt-BR');
  
  const items = state.news.filter(item => [item.titulo, item.resumo, item.texto, item.categoria].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term)));
  
  // Se estiver buscando, esconde a manchete e a lista secundária, e mostra só o grid
  if (term.length > 0) {
    if (mainHeadline) mainHeadline.style.display = 'none';
    const secondarySection = $('.secondary-news');
    if (secondarySection) secondarySection.style.display = 'none';
  } else {
    if (mainHeadline) mainHeadline.style.display = 'flex';
    const secondarySection = $('.secondary-news');
    if (secondarySection) secondarySection.style.display = 'flex';
  }

  // 1. Limpa tudo
  grid.replaceChildren();
  if (secondaryList) secondaryList.replaceChildren();
  $('#newsEmpty').hidden = items.length > 0;

  if (items.length === 0) return;

  // 2. Configura Manchete e Lista Secundária (apenas se não houver busca ativa)
  if (term.length === 0) {
    const featured = items[0];
    if (mainHeadline) {
      const image = safeImageUrl(featured.imagem);
      mainHeadline.style.backgroundImage = image ? `url('${image}')` : `linear-gradient(135deg, #183a63, #2c6daf)`;
      mainHeadline.querySelector('.category').textContent = normalizeText(featured.categoria || 'Destaque', 40);
      mainHeadline.querySelector('h1').textContent = normalizeText(featured.titulo, 140);
      mainHeadline.querySelector('p').textContent = normalizeText(featured.resumo || featured.texto, 160);
      mainHeadline.onclick = () => showNews(featured);
      mainHeadline.style.cursor = 'pointer';
    }

    const secondaryItems = items.slice(1, 4);
    if (secondaryList) {
      secondaryItems.forEach(item => {
        secondaryList.append(createSecondaryItem(item));
      });
    }

    // Adiciona as notícias restantes ao grid (ou todas, se preferir)
    const gridItems = items.slice(1); 
    for (const item of gridItems) grid.append(createNewsCard(item));
    
    // Se só tiver 1 notícia, coloca ela no grid também para não ficar vazio
    if (gridItems.length === 0) {
      grid.append(createNewsCard(featured));
    }

  } else {
    // Se estiver buscando, mostra tudo no grid
    for (const item of items) grid.append(createNewsCard(item));
  }
}

function createSecondaryItem(item) {
  const a = document.createElement('a');
  a.href = '#';
  a.className = 'news-item';
  a.onclick = (e) => { e.preventDefault(); showNews(item); };

  const img = document.createElement('img');
  const image = safeImageUrl(item.imagem);
  if (image) {
    img.src = image;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.remove(), { once: true });
  } else {
    img.style.display = 'none'; // Esconde se não tiver imagem
  }

  const content = document.createElement('div');
  content.className = 'news-item-content';

  const title = document.createElement('h3');
  title.textContent = normalizeText(item.titulo, 140);

  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${normalizeText(item.categoria || 'Notícias', 40)} • ${formatDate(item.data)}`;

  content.append(title, meta);
  if (image) a.append(img, content);
  else a.append(content);

  return a;
}

function createNewsCard(item) {
  const article = document.createElement('article');
  article.className = 'news-card-portal';
  article.onclick = () => showNews(item); // Torna o card inteiro clicável
  article.style.cursor = 'pointer';

  const image = safeImageUrl(item.imagem);
  if (image) {
    const img = document.createElement('img');
    img.className = 'news-image';
    img.src = image;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => img.replaceWith(imagePlaceholder()), { once: true });
    article.append(img);
  } else {
    article.append(imagePlaceholder());
  }

  const body = document.createElement('div');
  body.className = 'card-content';

  const meta = document.createElement('div');
  meta.className = 'meta';

  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.textContent = normalizeText(item.categoria || 'Notícias', 40);

  const time = document.createElement('time');
  time.dateTime = new Date(timestamp(item.data) || Date.now()).toISOString();
  time.textContent = formatDate(item.data);

  const title = document.createElement('h3');
  title.textContent = normalizeText(item.titulo || 'Notícia', 140);

  const summary = document.createElement('p');
  summary.textContent = normalizeText(item.resumo || item.texto, 160);

  const button = document.createElement('button');
  button.className = 'text-button';
  button.type = 'button';
  button.innerHTML = 'Ler notícia <span aria-hidden="true">→</span>';
  button.addEventListener('click', (e) => { e.stopPropagation(); showNews(item); });

  meta.append(chip, time);
  body.append(meta, title, summary, button);
  article.append(body);

  return article;
}

function showNews(item) {
  if (state.commentsStop) state.commentsStop();
  const root = $('#newsDetail'); root.replaceChildren();
  const category = document.createElement('span'); category.className = 'chip'; category.textContent = normalizeText(item.categoria || 'Notícias', 40);
  const title = document.createElement('h2'); title.id = 'newsDialogTitle'; title.textContent = normalizeText(item.titulo, 140);
  const meta = document.createElement('p'); meta.className = 'news-detail-meta'; meta.textContent = `Publicado em ${formatDate(item.data, true)}`;
  root.append(category, title, meta);
  const image = safeImageUrl(item.imagem);
  if (image) { const img = document.createElement('img'); img.className = 'news-detail-image'; img.src = image; img.alt = ''; img.addEventListener('error', () => img.remove(), { once: true }); root.append(img); }
  const content = document.createElement('div'); content.className = 'news-content'; content.textContent = normalizeText(item.texto); root.append(content);
  if (ADMIN_ROLES.has(state.role)) {
    const del = document.createElement('button'); del.className = 'small-button danger'; del.type = 'button'; del.textContent = 'Excluir notícia'; del.addEventListener('click', () => deleteNews(item)); root.append(del);
  }
  root.append(createComments(item.id));
  openDialog('newsDialog');
}

function createComments(newsId) {
  const section = document.createElement('section'); section.className = 'comments';
  const heading = document.createElement('h3'); heading.textContent = 'Comentários da comunidade';
  const list = document.createElement('div'); list.className = 'comment-list'; list.textContent = 'Carregando…';
  const form = document.createElement('form'); form.className = 'comment-form';
  const nameLabel = document.createElement('label'); nameLabel.textContent = 'Nome'; const name = document.createElement('input'); name.name = 'nome'; name.maxLength = 80; name.placeholder = 'Opcional'; nameLabel.append(name);
  const textLabel = document.createElement('label'); textLabel.textContent = 'Comentário'; const text = document.createElement('input'); text.name = 'texto'; text.required = true; text.minLength = 2; text.maxLength = 500; textLabel.append(text);
  const submit = document.createElement('button'); submit.className = 'button button-primary'; submit.type = 'submit'; submit.textContent = 'Enviar';
  form.append(nameLabel, textLabel, submit);
  form.addEventListener('submit', event => submitComment(event, newsId));
  section.append(heading, list, form);
  state.commentsStop = onValue(query(ref(db, `comentarios_noticias/${newsId}`), limitToLast(30)), snapshot => {
    list.replaceChildren();
    const comments = Object.values(snapshot.val() || {}).sort((a, b) => Number(a.data || 0) - Number(b.data || 0));
    if (!comments.length) { list.textContent = 'Ainda não há comentários.'; return; }
    for (const comment of comments) {
      const item = document.createElement('article'); item.className = 'comment';
      const author = document.createElement('strong'); author.textContent = normalizeText(comment.nome || 'Anônimo', 80);
      const time = document.createElement('time'); time.textContent = formatDate(comment.data, true);
      const body = document.createElement('p'); body.textContent = normalizeText(comment.texto, 500);
      item.append(author, time, body); list.append(item);
    }
  }, () => { list.textContent = 'Comentários temporariamente indisponíveis.'; });
  return section;
}

async function submitComment(event, newsId) {
  event.preventDefault(); const form = event.currentTarget;
  if (!state.user) return toast('Aguarde a sessão segura ser iniciada.', 'error');
  setBusy(form, true);
  try {
    const data = new FormData(form);
    await push(ref(db, `comentarios_noticias/${newsId}`), { nome: normalizeText(data.get('nome'), 80) || 'Anônimo', texto: normalizeText(data.get('texto'), 500), data: serverTimestamp(), uid: state.user.uid });
    form.reset(); toast('Comentário enviado.', 'success');
  } catch (error) { console.error(error); toast('Não foi possível enviar o comentário.', 'error'); }
  finally { setBusy(form, false); }
}

async function submitFeedback(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!state.user) return toast('Aguarde a sessão segura ser iniciada.', 'error');
  setBusy(form, true);
  let uploaded = null;
  try {
    const data = new FormData(form); const file = data.get('anexo'); uploaded = await uploadImage(file, 'complaint-evidence');
    await push(ref(db, 'reclamacoes_pendentes'), { tipo: normalizeText(data.get('tipo'), 20), nome: normalizeText(data.get('nome'), 80) || 'Anônimo', turma: normalizeText(data.get('turma'), 40), titulo: normalizeText(data.get('titulo'), 120), texto: normalizeText(data.get('texto'), 2000), anexoPath: uploaded.path, data: serverTimestamp(), uid: state.user.uid, status: 'pendente' });
    form.reset(); $('[data-count="texto"]').value = 0; closeDialog($('#ouvidoriaDialog')); toast('Mensagem enviada para análise.', 'success');
  } catch (error) {
    console.error(error); if (uploaded?.path) deleteObject(storageRef(storage, uploaded.path)).catch(() => {}); toast(error.message || 'Não foi possível enviar.', 'error');
  } finally { setBusy(form, false); }
}

async function submitRadioRequest(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!state.user) return toast('Aguarde a sessão segura ser iniciada.', 'error');
  setBusy(form, true);
  try {
    const data = new FormData(form);
    await push(ref(db, 'radio_musicas'), { solicitante: normalizeText(data.get('solicitante'), 80), serieSolicitante: normalizeText(data.get('serieSolicitante'), 40), musica: normalizeText(data.get('musica'), 160), mensagem: normalizeText(data.get('mensagem'), 300), tipo: data.get('mensagem') ? 'dedicatoria' : 'normal', status: 'pendente', data: serverTimestamp(), uid: state.user.uid });
    form.reset(); closeDialog($('#radioDialog')); toast('Pedido enviado para a curadoria.', 'success');
  } catch (error) { console.error(error); toast('Não foi possível enviar o pedido.', 'error'); }
  finally { setBusy(form, false); }
}

function loadSchedule() {
  const date = new Date(); const key = `${date.getFullYear
