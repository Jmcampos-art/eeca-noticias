import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getDatabase, ref, onValue, push, remove, serverTimestamp, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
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

// --- UTILITÁRIOS ---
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

function showConnectionNotice(message) {
  const notice = $('#connectionNotice');
  if (notice) {
    notice.textContent = message;
    notice.hidden = false;
  }
}

// --- INICIALIZAÇÃO DA INTERFACE ---
function initializeShell() {
  const dateEl = document.getElementById('currentDate');
  if (dateEl) {
    dateEl.textContent = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
  }

  const yearEl = $('#currentYear');
  if (yearEl) yearEl.textContent = new Date().getFullYear();
  
  const savedTheme = localStorage.getItem('eeca-theme');
  if (savedTheme === 'dark' || (!savedTheme && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.dataset.theme = 'dark';
  
  const themeToggle = $('#themeToggle');
  if (themeToggle) {
    themeToggle.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
    themeToggle.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      localStorage.setItem('eeca-theme', dark ? 'dark' : 'light');
      themeToggle.textContent = dark ? '☀' : '☾';
    });
  }

  const menuButton = $('#menuButton');
  if (menuButton) {
    menuButton.addEventListener('click', () => {
      const menu = $('#mobileNav');
      menu.hidden = !menu.hidden;
      menuButton.setAttribute('aria-expanded', String(!menu.hidden));
    });
    $$('#mobileNav a').forEach(link => link.addEventListener('click', () => { $('#mobileNav').hidden = true; menuButton.setAttribute('aria-expanded', 'false'); }));
  }

  $$('[data-open]').forEach(button => button.addEventListener('click', () => openDialog(button.dataset.open)));
  $$('.dialog').forEach(dialog => {
    $('[data-close]', dialog)?.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('click', event => { if (event.target === dialog) closeDialog(dialog); });
  });

  $$('textarea[maxlength]').forEach(area => area.addEventListener('input', () => { const output = document.querySelector(`[data-count="${area.name}"]`); if (output) output.value = area.value.length; }));

  const searchEl = $('#newsSearch');
  if (searchEl) searchEl.addEventListener('input', renderNews);

  const loginBtn = $('#loginButton');
  if (loginBtn) loginBtn.addEventListener('click', () => ADMIN_ROLES.has(state.role) ? openAdmin() : openDialog('loginDialog'));
  
  const logoutBtn = $('#logoutButton');
  if (logoutBtn) logoutBtn.addEventListener('click', logoutAdmin);

  const loginForm = $('#loginForm');
  if (loginForm) loginForm.addEventListener('submit', loginAdmin);

  const forgotBtn = $('#forgotPasswordBtn');
  if (forgotBtn) {
    forgotBtn.addEventListener('click', async () => {
      const email = prompt('Digite seu e-mail institucional para receber o link de redefinição:');
      if (!email) return;
      try {
        await sendPasswordResetEmail(auth, email.trim().toLowerCase());
        toast('E-mail de redefinição enviado. Verifique sua caixa de entrada.', 'success');
      } catch (error) {
        toast('Não foi possível enviar o e-mail. Verifique o endereço.', 'error');
      }
    });
  }

  const feedbackForm = $('#feedbackForm');
  if (feedbackForm) feedbackForm.addEventListener('submit', submitFeedback);
  
  const radioForm = $('#radioForm');
  if (radioForm) radioForm.addEventListener('submit', submitRadioRequest);

  const newsForm = $('#newsForm');
  if (newsForm) newsForm.addEventListener('submit', publishNews);

  $$('.admin-tabs [data-tab]').forEach(tab => tab.addEventListener('click', () => switchAdminTab(tab.dataset.tab)));
}

function updateIdentity() {
  const admin = ADMIN_ROLES.has(state.role);
  const loginBtn = $('#loginButton');
  if (loginBtn) loginBtn.textContent = admin ? 'Painel' : 'Equipe';
  const identityEl = $('#adminIdentity');
  if (identityEl) identityEl.textContent = admin && state.user ? `${state.user.email || 'Conta institucional'} • ${state.role}` : '';
}

// --- AUTENTICAÇÃO ---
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

async function loginAdmin(event) {
  event.preventDefault(); 
  const form = event.currentTarget; 
  setBusy(form, true, 'Verificando…');
  
  const data = new FormData(form);
  const email = normalizeText(data.get('email'), 200).toLowerCase().trim();
  const password = String(data.get('password') || '');

  if (!email || !password) {
    setBusy(form, false);
    return toast('Preencha e-mail e senha.', 'error');
  }
  if (!email.includes('@')) {
    setBusy(form, false);
    return toast('Digite um e-mail válido.', 'error');
  }

  try {
    state.authTransition = true;
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const token = await credential.user.getIdTokenResult(true); 
    const role = token.claims.role;

    if (!ADMIN_ROLES.has(role)) { 
      await signOut(auth); 
      throw new Error('ACESSO_NEGADO'); 
    }
    if (credential.user.disabled) {
      await signOut(auth);
      throw new Error('CONTA_DESATIVADA');
    }

    state.role = role; 
    state.user = credential.user; 
    updateIdentity(); 
    form.reset(); 
    closeDialog($('#loginDialog')); 
    openAdmin(); 
    toast('Acesso autorizado.', 'success');

  } catch (error) {
    console.error('Erro de login:', error);
    let message = 'E-mail ou senha incorretos.';
    
    switch (error.code) {
      case 'auth/user-not-found': message = 'Conta não encontrada. Verifique o e-mail.'; break;
      case 'auth/wrong-password': message = 'Senha incorreta. Tente novamente.'; break;
      case 'auth/too-many-requests': message = 'Muitas tentativas. Aguarde alguns minutos.'; break;
      case 'auth/invalid-email': message = 'O e-mail digitado não é válido.'; break;
      case 'auth/network-request-failed': message = 'Falha de conexão. Verifique sua internet.'; break;
      default:
        if (error.message === 'ACESSO_NEGADO') message = 'Esta conta não possui permissão para acessar o painel.';
        else if (error.message === 'CONTA_DESATIVADA') message = 'Esta conta foi desativada. Contate a direção.';
    }
    toast(message, 'error');
    const passwordInput = form.querySelector('input[name="password"]');
    if (passwordInput) passwordInput.value = '';

  } finally { 
    state.authTransition = false; 
    if (!auth.currentUser) {
      signInAnonymously(auth).catch(() => showConnectionNotice('Não foi possível conectar. Recarregue a página.'));
    }
    setBusy(form, false); 
  }
}

async function logoutAdmin() {
  state.adminStops.splice(0).forEach(stop => stop());
  await signOut(auth); 
  closeDialog($('#adminDialog')); 
  toast('Sessão encerrada.', 'success');
}

// --- NOTÍCIAS (CARREGAMENTO E RENDERIZAÇÃO) ---
function loadNews() {
  // Timeout de segurança: Se o Firebase demorar mais de 8 segundos, mostra aviso
  const timeoutId = setTimeout(() => {
    if (state.news.length === 0) {
      showConnectionNotice('O servidor está demorando para responder. Verifique sua conexão ou as regras do Firebase.');
      $('#newsGrid').setAttribute('aria-busy', 'false');
      const grid = $('#newsGrid');
      if (grid) {
        grid.replaceChildren();
        const errorMsg = document.createElement('p');
        errorMsg.className = 'muted';
        errorMsg.style.gridColumn = '1 / -1';
        errorMsg.textContent = 'Não foi possível carregar as notícias no momento.';
        grid.append(errorMsg);
      }
    }
  }, 8000);

  onValue(query(ref(db, 'noticias'), limitToLast(60)), snapshot => {
    clearTimeout(timeoutId); // Firebase respondeu, cancela o aviso de erro
    const value = snapshot.val() || {};
    state.news = Object.entries(value).map(([id, item]) => ({ id, ...item })).sort((a, b) => timestamp(b.data) - timestamp(a.data));
    
    const countEl = $('#newsCount');
    if (countEl) countEl.textContent = state.news.length;
    const grid = $('#newsGrid');
    if (grid) grid.setAttribute('aria-busy', 'false');
    const notice = $('#connectionNotice');
    if (notice) notice.hidden = true;
    
    renderNews();
  }, error => {
    clearTimeout(timeoutId);
    console.error('Falha ao carregar notícias.', error);
    state.news = [];
    const grid = $('#newsGrid');
    if (grid) grid.setAttribute('aria-busy', 'false');
    renderNews();
    showConnectionNotice('Erro de conexão com o Firebase. Verifique as regras do banco de dados.');
  });
}

function renderNews() {
  const grid = $('#newsGrid');
  const mainHeadline = $('#mainHeadline');
  const secondaryList = $('#secondaryNewsList');
  const searchEl = $('#newsSearch');
  const term = searchEl ? searchEl.value.trim().toLocaleLowerCase('pt-BR') : '';
  
  const items = state.news.filter(item => [item.titulo, item.resumo, item.texto, item.categoria].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term)));
  
  if (term.length > 0) {
    if (mainHeadline) mainHeadline.style.display = 'none';
    const secondarySection = $('.secondary-news');
    if (secondarySection) secondarySection.style.display = 'none';
  } else {
    if (mainHeadline) mainHeadline.style.display = 'flex';
    const secondarySection = $('.secondary-news');
    if (secondarySection) secondarySection.style.display = 'flex';
  }

  if (grid) grid.replaceChildren();
  if (secondaryList) secondaryList.replaceChildren();
  
  const emptyEl = $('#newsEmpty');
  if (emptyEl) emptyEl.hidden = items.length > 0;

  if (items.length === 0) return;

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
    if (secondaryList) secondaryItems.forEach(item => secondaryList.append(createSecondaryItem(item)));

    const gridItems = items.slice(1); 
    if (grid) {
      for (const item of gridItems) grid.append(createNewsCard(item));
      if (gridItems.length === 0) grid.append(createNewsCard(featured));
    }
  } else {
    if (grid) for (const item of items) grid.append(createNewsCard(item));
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
    img.style.display = 'none';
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
  article.onclick = () => showNews(item);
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
  const root = $('#newsDetail'); 
  if (!root) return;
  
  root.innerHTML = `
    <div class="news-loading-skeleton" style="padding:20px; text-align:center;">
      <span class="chip" style="display:inline-block; margin-bottom:15px;">${normalizeText(item.categoria || 'Notícias', 40)}</span>
      <h2 style="margin-bottom:15px;">${normalizeText(item.titulo, 140)}</h2>
      <p class="muted">Carregando conteúdo…</p>
    </div>
  `;
  openDialog('newsDialog');

  setTimeout(() => {
    root.replaceChildren();
    
    const category = document.createElement('span'); category.className = 'chip'; category.textContent = normalizeText(item.categoria || 'Notícias', 40);
    const title = document.createElement('h2'); title.id = 'newsDialogTitle'; title.textContent = normalizeText(item.titulo, 140);
    const meta = document.createElement('p'); meta.className = 'news-detail-meta'; meta.textContent = `Publicado em ${formatDate(item.data, true)}`;
    root.append(category, title, meta);
    
    const image = safeImageUrl(item.imagem);
    if (image) { const img = document.createElement('img'); img.className = 'news-detail-image'; img.src = image; img.alt = ''; img.loading = 'lazy'; img.addEventListener('error', () => img.remove(), { once: true }); root.append(img); }
    
    const content = document.createElement('div'); content.className = 'news-content'; content.textContent = normalizeText(item.texto); root.append(content);
    
    if (ADMIN_ROLES.has(state.role)) {
      const del = document.createElement('button'); del.className = 'small-button danger'; del.type = 'button'; del.textContent = 'Excluir notícia'; del.addEventListener('click', () => deleteNews(item)); root.append(del);
    }
    
    root.append(
