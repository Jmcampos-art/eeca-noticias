import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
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

function isArchivedCampaign(item) {
  const content = [item?.titulo, item?.resumo, item?.texto, item?.categoria]
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
  return content.includes('setembro amarelo') || content.includes('prevencao do suicidio');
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
  
  // Tema, menu e diálogos são controlados pelo shell independente no HTML.

  $$('textarea[maxlength]').forEach(area => area.addEventListener('input', () => { const output = document.querySelector(`[data-count="${area.name}"]`); if (output) output.value = area.value.length; }));

  const searchEl = $('#newsSearch');
  if (searchEl) searchEl.addEventListener('input', renderNews);

  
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

function openAdmin() {
  if (!ADMIN_ROLES.has(state.role)) return openDialog('loginDialog');
  state.adminStops.splice(0).forEach(stop => stop());
  state.adminStops.push(onValue(query(ref(db, 'reclamacoes_pendentes'), limitToLast(100)), snapshot => renderInbox(snapshot.val() || {}), () => { $('#inboxList').textContent = 'Sem permissão para carregar a caixa de entrada.'; }));
  state.adminStops.push(onValue(query(ref(db, 'radio_musicas'), limitToLast(100)), snapshot => renderRequests(snapshot.val() || {}), () => { $('#requestList').textContent = 'Sem permissão para carregar pedidos.'; }));
  openDialog('adminDialog');
}

function switchAdminTab(name) {
  $$('.admin-tabs [data-tab]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.tab === name)));
  $$('[data-panel]').forEach(panel => panel.hidden = panel.dataset.panel !== name);
}

async function publishNews(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!ADMIN_ROLES.has(state.role)) return toast('Sessão administrativa necessária.', 'error');
  setBusy(form, true, 'Publicando…'); let upload = null;
  try {
    const data = new FormData(form); upload = await uploadImage(data.get('imagem'), 'news');
    await push(ref(db, 'noticias'), { titulo: normalizeText(data.get('titulo'), 140), categoria: normalizeText(data.get('categoria'), 40), resumo: normalizeText(data.get('resumo'), 240), texto: normalizeText(data.get('texto'), 10000), imagem: upload.url, imagemPath: upload.path, data: serverTimestamp(), autorUid: state.user.uid });
    form.reset(); toast('Notícia publicada.', 'success');
  } catch (error) { console.error(error); if (upload?.path) deleteObject(storageRef(storage, upload.path)).catch(() => {}); toast(error.message || 'Falha ao publicar.', 'error'); }
  finally { setBusy(form, false); }
}

async function deleteNews(item) {
  if (!ADMIN_ROLES.has(state.role) || !confirm('Excluir esta notícia permanentemente?')) return;
  try {
    await remove(ref(db, `noticias/${item.id}`)); await remove(ref(db, `comentarios_noticias/${item.id}`));
    if (item.imagemPath) await deleteObject(storageRef(storage, item.imagemPath)).catch(() => {});
    closeDialog($('#newsDialog')); toast('Notícia excluída.', 'success');
  } catch (error) { console.error(error); toast('Não foi possível excluir.', 'error'); }
}

function renderInbox(data) {
  const list = $('#inboxList'); list.replaceChildren();
  const items = Object.entries(data).map(([id, value]) => ({ id, ...value })).sort((a, b) => timestamp(b.data) - timestamp(a.data));
  if (!items.length) { list.textContent = 'Nenhuma mensagem pendente.'; return; }
  items.forEach(item => {
    const card = document.createElement('article'); card.className = 'admin-item';
    const head = document.createElement('div'); head.className = 'admin-item-head'; const title = document.createElement('h3'); title.textContent = `${normalizeText(item.tipo, 20)} • ${normalizeText(item.titulo, 120)}`; const time = document.createElement('time'); time.textContent = formatDate(item.data, true); head.append(title, time);
    const author = document.createElement('small'); author.textContent = `${normalizeText(item.nome || 'Anônimo', 80)}${item.turma ? ` • ${normalizeText(item.turma, 40)}` : ''}`;
    const body = document.createElement('p'); body.textContent = normalizeText(item.texto, 2000);
    const actions = document.createElement('div'); actions.className = 'admin-item-actions'; const archive = actionButton('Arquivar', 'approve', () => archiveInbox(item)); const discard = actionButton('Excluir', 'danger', () => discardInbox(item)); actions.append(archive, discard); card.append(head, author, body, actions); list.append(card);
  });
}

function renderRequests(data) {
  const list = $('#requestList'); list.replaceChildren(); const items = Object.entries(data).map(([id, value]) => ({ id, ...value })).sort((a, b) => timestamp(b.data) - timestamp(a.data));
  if (!items.length) { list.textContent = 'Nenhum pedido recebido.'; return; }
  items.forEach(item => { const card = document.createElement('article'); card.className = 'admin-item'; const head = document.createElement('div'); head.className = 'admin-item-head'; const title = document.createElement('h3'); title.textContent = normalizeText(item.musica, 160); const status = document.createElement('span'); status.className = 'chip'; status.textContent = normalizeText(item.status || 'pendente', 20); head.append(title, status); const body = document.createElement('p'); body.textContent = `${normalizeText(item.solicitante, 80)} • ${normalizeText(item.serieSolicitante, 40)}${item.mensagem ? `\n${normalizeText(item.mensagem, 300)}` : ''}`; const actions = document.createElement('div'); actions.className = 'admin-item-actions'; actions.append(actionButton('Aprovar', 'approve', () => updateRequest(item.id, 'aprovada')), actionButton('Negar', 'danger', () => updateRequest(item.id, 'negada'))); card.append(head, body, actions); list.append(card); });
}

function actionButton(label, className, handler) { const button = document.createElement('button'); button.type = 'button'; button.className = `small-button ${className}`; button.textContent = label; button.addEventListener('click', handler); return button; }

async function archiveInbox(item) {
  try { const archived = { ...item }; delete archived.id; archived.arquivadoEm = serverTimestamp(); archived.arquivadoPor = state.user.uid; await set(ref(db, `mensagens_arquivadas/${item.id}`), archived); await remove(ref(db, `reclamacoes_pendentes/${item.id}`)); toast('Mensagem arquivada.', 'success'); } catch (error) { console.error(error); toast('Falha ao arquivar.', 'error'); }
}

async function discardInbox(item) {
  if (!confirm('Excluir esta mensagem permanentemente?')) return;
  try { await remove(ref(db, `reclamacoes_pendentes/${item.id}`)); if (item.anexoPath) await deleteObject(storageRef(storage, item.anexoPath)).catch(() => {}); toast('Mensagem excluída.', 'success'); } catch (error) { console.error(error); toast('Falha ao excluir.', 'error'); }
}

async function updateRequest(id, status) {
  try { await update(ref(db, `radio_musicas/${id}`), { status, moderadoEm: serverTimestamp(), moderadoPor: state.user.uid }); toast(`Pedido ${status}.`, 'success'); } catch (error) { console.error(error); toast('Falha ao atualizar o pedido.', 'error'); }
}

initializeShell();
loadNews();
loadSchedule();
window.__eecaOpenTeam = () => ADMIN_ROLES.has(state.role) ? openAdmin() : openDialog('loginDialog');
window.__eecaAuthReady = true;
window.__eecaBootReady = true;
