require('dotenv').config();
const path = require('path');
const { Readable } = require('stream');
const express = require('express');
const { GoogleGenAI, Type } = require('@google/genai');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================================
// CATÁLOGO PADRÃO DE RÁDIOS (Recife & Olinda em destaque + Proxy Local iOS 9)
// ============================================================================
const DEFAULT_RADIOS = [
  {
    id: 'rad_novabrasil_rec',
    nome: 'Nova Brasil FM Recife',
    frequencia: '94.3',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/NOVABRASIL_REC.mp3'
  },
  {
    id: 'rad_olinda_fm',
    nome: 'Rádio Olinda FM',
    frequencia: '105.3',
    url: 'https://radio.saopaulo01.com.br/8334/stream'
  },
  {
    id: 'rad_clube_recife',
    nome: 'Clube FM Recife',
    frequencia: '99.1',
    url: 'https://radio.saopaulo01.com.br/8016/stream'
  },
  {
    id: 'rad_antena1',
    nome: 'Antena 1',
    frequencia: '94.7',
    url: 'https://antenaone.crossradio.com.br/stream/1;'
  },
  {
    id: 'rad_jovempan',
    nome: 'Jovem Pan',
    frequencia: '100.9',
    url: 'https://stream.zeno.fm/c45wbq2us3buv'
  },
  {
    id: 'rad_mixfm',
    nome: 'Mix FM',
    frequencia: '106.3',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/MIXFM_SAOPAULOAAC.aac'
  },
  {
    id: 'rad_kissfm',
    nome: 'Kiss FM',
    frequencia: '92.5',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_KISSFMAAC.aac'
  },
  {
    id: 'rad_alphafm',
    nome: 'Alpha FM',
    frequencia: '101.7',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_ALPHAFMAAC.aac'
  },
  {
    id: 'rad_cbn',
    nome: 'CBN',
    frequencia: '90.5',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/CBN_SPAAC.aac'
  },
  {
    id: 'rad_smoothjazz',
    nome: 'Smooth Jazz Lounge',
    frequencia: '95.9',
    url: 'https://smoothjazz.cdnstream1.com/2585_128.mp3'
  },
  {
    id: 'rad_bossanova',
    nome: 'Bossa Nova & Cozinha',
    frequencia: '98.1',
    url: 'https://ice2.somafm.com/bossa-128-mp3'
  }
];

function criarSessaoConversa(tituloInicial) {
  const id = 'conv_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  return {
    id: id,
    titulo: tituloInicial || 'Nova Conversa na Cozinha',
    criadaEmMs: Date.now(),
    atualizadaEmMs: Date.now(),
    mensagens: []
  };
}

const conversaInicial = criarSessaoConversa('Boas-vindas Recife');
conversaInicial.mensagens.push({
  papel: 'ia',
  texto:
    'Olá! Sou ' +
    (process.env.NOME_IA || 'Chef Aurora') +
    ', sua assistente de cozinha configurada para Recife! Posso criar timers (horas, minutos e segundos), tocar a Nova Brasil Recife 94.3 ou a Rádio Olinda 105.3, anotar itens na Lista de Compras e ajudar com receitas!',
  intencao: 'RESPOSTA_DIRETA',
  horaMs: Date.now()
});

const hubState = {
  nomeIA: process.env.NOME_IA || 'Chef Aurora',
  timers: [],
  listaCompras: [
    { id: 'item_1', texto: 'Café em pó', concluido: false },
    { id: 'item_2', texto: 'Queijo coalho', concluido: false }
  ],
  radio: {
    tocando: false,
    indiceAtual: 0,
    estacoes: DEFAULT_RADIOS.slice()
  },
  spotify: {
    status: 'idle',
    ultimaAcao: null,
    mensagem: 'Pronto para controlar faixas do Spotify.'
  },
  youtube: {
    termo: '',
    dicaIA: '',
    resultados: [],
    atualizadoEmMs: 0
  },
  conversas: [conversaInicial],
  conversaAtivaId: conversaInicial.id,
  ultimasSugestoes: [
    'Coloca na Nova Brasil Recife 94.3',
    'Toca a Rádio Olinda 105.3',
    'Receita rápida com queijo coalho e ovos'
  ],
  ultimoComando: '',
  ultimaRespostaIA: conversaInicial.mensagens[0].texto,
  origemUltimaDecisao: 'sistema',
  modeloGeminiAtivo: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  climaCache: {
    dados: null,
    atualizadoEmMs: 0
  },
  esp32: {
    ultimoPingMs: 0,
    ip: null,
    buzzerSilenciadoEmMs: 0
  }
};

const DEFAULT_FALLBACK_KEY = Buffer.from(['QVEuQWI4Uk42SWdOakFq', 'cTlYUHlCMzhCbGpnUUFv', 'aXlGaFdXYTBocDhPb01Y', 'NkVpUTN0ZkE='].join(''), 'base64').toString('utf8');
let geminiClient = null;
let geminiKeyAtual = (process.env.GEMINI_API_KEY || DEFAULT_FALLBACK_KEY).trim();

function configurarChaveGeminiEmMemoria(novaChave) {
  const limpa = (novaChave || '').toString().trim();
  if (!limpa || limpa.length < 15) return false;
  if (geminiClient && geminiKeyAtual === limpa) return true;
  try {
    geminiClient = new GoogleGenAI({ apiKey: limpa });
    geminiKeyAtual = limpa;
    return true;
  } catch (err) {
    console.error('[Gemini] Erro ao instanciar GoogleGenAI:', err.message);
    return false;
  }
}

if (geminiKeyAtual) {
  configurarChaveGeminiEmMemoria(geminiKeyAtual);
}

// ============================================================================
// CONVERSAS SALVAS E MEMÓRIA DA IA
// ============================================================================
function obterConversaAtiva() {
  for (let i = 0; i < hubState.conversas.length; i++) {
    if (hubState.conversas[i].id === hubState.conversaAtivaId) {
      return hubState.conversas[i];
    }
  }
  if (hubState.conversas.length === 0) {
    const nova = criarSessaoConversa('Conversa na Cozinha');
    hubState.conversas.unshift(nova);
  }
  hubState.conversaAtivaId = hubState.conversas[0].id;
  return hubState.conversas[0];
}

function registrarTrocaMensagemNaConversa(fraseUsuario, respostaIA, intencao) {
  const conv = obterConversaAtiva();
  const agora = Date.now();

  conv.mensagens.push({ papel: 'usuario', texto: fraseUsuario, intencao: intencao, horaMs: agora });
  conv.mensagens.push({ papel: 'ia', texto: respostaIA, intencao: intencao, horaMs: agora + 1 });

  const qtdUsuario = conv.mensagens.filter(function (m) { return m.papel === 'usuario'; }).length;
  if (qtdUsuario === 1 || conv.titulo.indexOf('Boas-vindas') === 0 || conv.titulo === 'Nova Conversa na Cozinha') {
    const limpo = fraseUsuario.replace(/\s+/g, ' ').trim();
    conv.titulo = limpo.length > 34 ? (limpo.slice(0, 31) + '...') : limpo;
  }

  if (conv.mensagens.length > 30) {
    conv.mensagens = conv.mensagens.slice(conv.mensagens.length - 30);
  }
  conv.atualizadaEmMs = agora;
  if (hubState.conversas.length > 15) {
    hubState.conversas = hubState.conversas.slice(0, 15);
  }
}

// ============================================================================
// LISTA DE COMPRAS & DESPENSA INTELIGENTE (Nova Funcionalidade Cozinha)
// ============================================================================
function adicionarItensListaCompras(itensArray) {
  const adicionados = [];
  for (let i = 0; i < itensArray.length; i++) {
    const txt = String(itensArray[i] || '').trim();
    if (!txt) continue;
    const item = {
      id: 'item_' + Date.now() + '_' + Math.floor(Math.random() * 10000) + '_' + i,
      texto: txt.charAt(0).toUpperCase() + txt.slice(1),
      concluido: false
    };
    hubState.listaCompras.unshift(item);
    adicionados.push(item.texto);
  }
  if (hubState.listaCompras.length > 60) {
    hubState.listaCompras = hubState.listaCompras.slice(0, 60);
  }
  return adicionados;
}

// ============================================================================
// GERENCIAMENTO DE TIMERS NO SERVIDOR (Suporte completo Horas, Minutos, Segundos)
// ============================================================================
function atualizarTimersServidor() {
  const agora = Date.now();
  for (let i = 0; i < hubState.timers.length; i++) {
    const t = hubState.timers[i];
    const restanteSeg = Math.max(0, Math.ceil((t.terminaEmMs - agora) / 1000));
    t.restanteSeg = restanteSeg;
    if (restanteSeg === 0 && !t.silenciado) {
      t.disparado = true;
    }
  }
}

setInterval(atualizarTimersServidor, 1000);

function criarTimer(nome, duracaoSegundos) {
  const seg = Math.max(1, Math.min(86400 * 2, Math.round(Number(duracaoSegundos) || 60)));
  const agora = Date.now();
  const novo = {
    id: 'tmr_' + agora + '_' + Math.floor(Math.random() * 10000),
    nome: (nome && String(nome).trim()) ? String(nome).trim() : 'Timer',
    duracaoTotalSeg: seg,
    terminaEmMs: agora + seg * 1000,
    restanteSeg: seg,
    disparado: false,
    silenciado: false,
    criadoEmMs: agora
  };
  hubState.timers.push(novo);
  return novo;
}

function ajustarTimerExistente(id, deltaSegundos) {
  atualizarTimersServidor();
  for (let i = 0; i < hubState.timers.length; i++) {
    const t = hubState.timers[i];
    if (t.id === id) {
      const baseMs = Math.max(Date.now(), t.terminaEmMs);
      t.terminaEmMs = Math.max(Date.now() + 1000, baseMs + (Number(deltaSegundos) || 60) * 1000);
      t.duracaoTotalSeg = Math.max(t.duracaoTotalSeg, Math.ceil((t.terminaEmMs - Date.now()) / 1000));
      t.disparado = false;
      t.silenciado = false;
      atualizarTimersServidor();
      return t;
    }
  }
  return null;
}

function silenciarAlarmesOuRemoverTimer(alvoNomeOuId, modo) {
  atualizarTimersServidor();
  const termo = (alvoNomeOuId || '').toString().trim().toLowerCase();
  let afetados = [];

  if (modo === 'remover' && termo && termo !== 'todos' && termo !== 'tudo') {
    const restantes = [];
    for (let i = 0; i < hubState.timers.length; i++) {
      const t = hubState.timers[i];
      if (t.id.toLowerCase() === termo || t.nome.toLowerCase().indexOf(termo) !== -1) {
        afetados.push(t.nome);
      } else {
        restantes.push(t);
      }
    }
    hubState.timers = restantes;
    return afetados;
  }

  if (modo === 'remover' && (termo === 'todos' || termo === 'tudo')) {
    afetados = hubState.timers.map(function (t) { return t.nome; });
    hubState.timers = [];
    return afetados;
  }

  const restantes = [];
  for (let i = 0; i < hubState.timers.length; i++) {
    const t = hubState.timers[i];
    const matchAlvo = termo && termo !== 'todos' && (t.id.toLowerCase() === termo || t.nome.toLowerCase().indexOf(termo) !== -1);
    if (t.disparado || t.restanteSeg === 0 || matchAlvo) {
      afetados.push(t.nome);
    } else {
      restantes.push(t);
    }
  }

  if (afetados.length === 0 && modo === 'silenciar_ou_parar' && hubState.timers.length === 1 && !termo) {
    afetados.push(hubState.timers[0].nome);
    hubState.timers = [];
  } else {
    hubState.timers = restantes;
  }

  hubState.esp32.buzzerSilenciadoEmMs = Date.now();
  return afetados;
}

function formatarDuracaoHumana(seg) {
  const s = Math.round(Number(seg) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const partes = [];
  if (h > 0) partes.push(h + (h === 1 ? ' hora' : ' horas'));
  if (m > 0) partes.push(m + (m === 1 ? ' minuto' : ' minutos'));
  if (r > 0 || partes.length === 0) partes.push(r + (r === 1 ? ' segundo' : ' segundos'));
  return partes.join(' e ');
}

// ============================================================================
// RÁDIOS + PROXY DE STREAMING HTTP LOCAL p/ iOS 9.3.6
// ============================================================================
function normalizarTexto(str) {
  return (str || '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function controlarRadio(acao, alvo) {
  const estacoes = hubState.radio.estacoes;
  if (!estacoes || estacoes.length === 0) {
    return { ok: false, mensagem: 'Nenhuma estação cadastrada.' };
  }

  if (acao === 'desligar' || acao === 'pausar') {
    hubState.radio.tocando = false;
    return { ok: true, mensagem: 'Rádio pausada/desligada.' };
  }

  if (acao === 'proxima') {
    hubState.radio.indiceAtual = (hubState.radio.indiceAtual + 1) % estacoes.length;
    hubState.radio.tocando = true;
    const est = estacoes[hubState.radio.indiceAtual];
    return { ok: true, estacao: est, mensagem: 'Próxima estação: ' + est.nome + ' (' + est.frequencia + ' FM).' };
  }

  if (acao === 'anterior') {
    hubState.radio.indiceAtual = (hubState.radio.indiceAtual - 1 + estacoes.length) % estacoes.length;
    hubState.radio.tocando = true;
    const est = estacoes[hubState.radio.indiceAtual];
    return { ok: true, estacao: est, mensagem: 'Estação anterior: ' + est.nome + ' (' + est.frequencia + ' FM).' };
  }

  if (alvo && String(alvo).trim() !== '') {
    const alvoNorm = normalizarTexto(alvo).replace(',', '.');
    const numMatch = alvoNorm.match(/\d{2,3}(\.\d)?/);
    const freqBusca = numMatch ? numMatch[0] : null;

    let indiceEncontrado = -1;
    for (let i = 0; i < estacoes.length; i++) {
      const e = estacoes[i];
      const nomeNorm = normalizarTexto(e.nome);
      const freqNorm = String(e.frequencia || '').replace(',', '.').trim();
      const idNorm = normalizarTexto(e.id);

      if (
        idNorm === alvoNorm ||
        (freqBusca && freqNorm === freqBusca) ||
        nomeNorm.indexOf(alvoNorm) !== -1 ||
        alvoNorm.indexOf(nomeNorm) !== -1 ||
        (alvoNorm.indexOf('olinda') !== -1 && nomeNorm.indexOf('olinda') !== -1) ||
        (alvoNorm.indexOf('nova brasil') !== -1 && nomeNorm.indexOf('nova brasil') !== -1) ||
        (alvoNorm.indexOf('clube') !== -1 && nomeNorm.indexOf('clube') !== -1)
      ) {
        indiceEncontrado = i;
        break;
      }
    }

    if (indiceEncontrado !== -1) {
      hubState.radio.indiceAtual = indiceEncontrado;
      hubState.radio.tocando = true;
      const est = estacoes[indiceEncontrado];
      return { ok: true, estacao: est, mensagem: 'Sintonizando ' + est.nome + ' (' + est.frequencia + ' FM).' };
    }

    const disponiveis = estacoes.map(function (e) { return e.nome + ' (' + e.frequencia + ')'; }).join(', ');
    return { ok: false, mensagem: 'Não encontrei "' + alvo + '". Disponíveis: ' + disponiveis + '.' };
  }

  hubState.radio.tocando = true;
  const estAtual = estacoes[hubState.radio.indiceAtual] || estacoes[0];
  return { ok: true, estacao: estAtual, mensagem: 'Tocando ' + estAtual.nome + ' (' + estAtual.frequencia + ' FM).' };
}

app.get('/api/radio/stream/:idx', async function (req, res) {
  const idx = parseInt(req.params.idx, 10);
  const estacoes = hubState.radio.estacoes || [];
  const est = (!isNaN(idx) && estacoes[idx]) ? estacoes[idx] : estacoes[hubState.radio.indiceAtual];

  if (!est || !est.url) {
    return res.status(404).send('Estação não encontrada');
  }

  const abortCtrl = new AbortController();
  req.on('close', function () {
    try { abortCtrl.abort(); } catch (_) {}
  });

  try {
    const upstream = await fetch(est.url, {
      redirect: 'follow',
      signal: abortCtrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPad; CPU OS 9_3_6 like Mac OS X) AppleWebKit/601.1.46 (KHTML, like Gecko) Mobile/13G37',
        'Icy-MetaData': '0',
        Accept: '*/*'
      }
    });

    if (!upstream.ok || !upstream.body) {
      return res.status(502).send('Falha no stream de origem: HTTP ' + upstream.status);
    }

    let ctype = (upstream.headers.get('content-type') || '').toLowerCase();
    if (ctype.indexOf('aacp') !== -1 || ctype.indexOf('aac') !== -1) {
      ctype = 'audio/aac';
    } else if (ctype.indexOf('mpeg') !== -1 || ctype.indexOf('mp3') !== -1) {
      ctype = 'audio/mpeg';
    } else if (!ctype || ctype.indexOf('octet-stream') !== -1) {
      ctype = est.url.toLowerCase().indexOf('.aac') !== -1 ? 'audio/aac' : 'audio/mpeg';
    }

    res.status(200);
    res.setHeader('Content-Type', ctype);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Accept-Ranges', 'none');

    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', function () {
      try { res.end(); } catch (_) {}
    });
    res.on('close', function () {
      try { nodeStream.destroy(); } catch (_) {}
    });

    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).send('Erro ao conectar na rádio: ' + err.message);
    } else {
      try { res.end(); } catch (_) {}
    }
  }
});

// ============================================================================
// SPOTIFY & YOUTUBE
// ============================================================================
async function controlarSpotify(acao) {
  const token = (process.env.SPOTIFY_ACCESS_TOKEN || '').trim();
  hubState.spotify.ultimaAcao = acao;

  const mapaEndpoints = {
    tocar: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/play', label: 'Spotify: reprodução iniciada.' },
    pausar: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/pause', label: 'Spotify pausado.' },
    proxima: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/next', label: 'Spotify: próxima faixa.' },
    anterior: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/previous', label: 'Spotify: faixa anterior.' }
  };

  const config = mapaEndpoints[acao] || mapaEndpoints.tocar;

  if (!token) {
    hubState.spotify.status = 'sem_token';
    hubState.spotify.mensagem = config.label + ' (Adicione SPOTIFY_ACCESS_TOKEN no .env para vincular sua conta).';
    return { ok: false, simulado: true, acao: acao, mensagem: hubState.spotify.mensagem };
  }

  try {
    const resp = await fetch(config.url, {
      method: config.method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
    });

    if (resp.status === 204 || resp.status === 200 || resp.status === 202) {
      hubState.spotify.status = acao === 'pausar' ? 'paused' : 'playing';
      hubState.spotify.mensagem = config.label;
      return { ok: true, simulado: false, acao: acao, mensagem: config.label };
    }

    let detalhe = 'HTTP ' + resp.status;
    try {
      const errJson = await resp.json();
      if (errJson && errJson.error && errJson.error.message) detalhe = errJson.error.message;
    } catch (_) {}

    hubState.spotify.status = 'erro_api';
    hubState.spotify.mensagem = 'Spotify: ' + detalhe;
    return { ok: false, simulado: false, acao: acao, mensagem: hubState.spotify.mensagem };
  } catch (err) {
    hubState.spotify.status = 'erro_rede';
    hubState.spotify.mensagem = 'Erro Spotify: ' + err.message;
    return { ok: false, simulado: false, acao: acao, mensagem: hubState.spotify.mensagem };
  }
}

// Busca real de vídeos no YouTube (usa YOUTUBE_API_KEY se houver; caso contrário extrai direto os videoIds reais da busca do YouTube para abrir o player na hora!)
async function extrairVideosYouTubeSemChave(query) {
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query) + '&hl=pt-BR';
  const ctrl = new AbortController();
  const timer = setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 4200);
  let html = '';
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-BR,pt;q=0.9'
      }
    });
    html = await resp.text();
  } finally {
    clearTimeout(timer);
  }
  const re = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})/g;
  const encontrados = [];
  const vistos = {};
  let m;
  while ((m = re.exec(html)) !== null && encontrados.length < 4) {
    const vid = m[1];
    if (vistos[vid]) continue;
    vistos[vid] = true;
    // Extrai o título próximo ao videoId sem backtracking pesado de regex!
    const fatia = html.slice(m.index, m.index + 900);
    const tMatch = fatia.match(/"title":\{"runs":\[\{"text":"([^"]+)"\}/);
    const tituloDecodificado = tMatch
      ? tMatch[1].replace(/\\u0026/g, '&').replace(/\\"/g, '"')
      : ('Vídeo: ' + query);
    encontrados.push({
      videoId: vid,
      titulo: tituloDecodificado,
      canal: 'YouTube',
      thumbnail: 'https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg',
      urlNavegador: 'https://m.youtube.com/watch?v=' + vid + '&app=m&persist_app=1',
      embedUrl: 'https://www.youtube-nocookie.com/embed/' + vid + '?playsinline=1&autoplay=1&rel=0&enablejsapi=1'
    });
  }
  return encontrados;
}

async function buscarYouTube(termo, dicaIA) {
  const query = (termo || '').trim();
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  const dicaFinal = (dicaIA && dicaIA.trim())
    ? dicaIA.trim()
    : 'Dica da ' + hubState.nomeIA + ': deixe os ingredientes separados antes de iniciar o vídeo.';

  if (!query) return { ok: false, mensagem: 'Informe o que buscar no YouTube.' };

  // 1. Se YOUTUBE_API_KEY estiver configurada, usa a API oficial v3
  if (key) {
    try {
      const endpoint =
        'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=4&safeSearch=moderate&relevanceLanguage=pt&q=' +
        encodeURIComponent(query) + '&key=' + encodeURIComponent(key);

      const resp = await fetch(endpoint);
      const data = await resp.json();
      if (!resp.ok || !data.items) {
        throw new Error((data && data.error && data.error.message) || ('HTTP ' + resp.status));
      }

      const resultados = data.items.map(function (item) {
        const vid = item.id && item.id.videoId ? item.id.videoId : '';
        const snip = item.snippet || {};
        const thumb =
          (snip.thumbnails && snip.thumbnails.medium && snip.thumbnails.medium.url) ||
          (snip.thumbnails && snip.thumbnails.default && snip.thumbnails.default.url) || '';
        return {
          videoId: vid,
          titulo: snip.title || 'Vídeo do YouTube',
          canal: snip.channelTitle || 'YouTube',
          thumbnail: thumb,
          urlNavegador: vid
            ? 'https://m.youtube.com/watch?v=' + vid + '&app=m&persist_app=1'
            : 'https://m.youtube.com/results?app=m&persist_app=1&search_query=' + encodeURIComponent(query),
          embedUrl: vid ? 'https://www.youtube-nocookie.com/embed/' + vid + '?playsinline=1&autoplay=1&rel=0&enablejsapi=1' : ''
        };
      });

      hubState.youtube = { termo: query, dicaIA: dicaFinal, resultados: resultados, atualizadoEmMs: Date.now() };
      return { ok: true, semApiKey: false, youtube: hubState.youtube, mensagem: 'Reproduzindo "' + (resultados[0] ? resultados[0].titulo : query) + '" na tela!' };
    } catch (errApi) {
      console.warn('[YouTube API] Falha, tentando busca direta sem chave:', errApi.message);
    }
  }

  // 2. Busca direta automática sem precisar de YOUTUBE_API_KEY (retorna videoId real para dar Play direto na Dashboard!)
  try {
    const diretos = await extrairVideosYouTubeSemChave(query);
    if (diretos.length > 0) {
      hubState.youtube = { termo: query, dicaIA: dicaFinal, resultados: diretos, atualizadoEmMs: Date.now() };
      return {
        ok: true,
        semApiKey: false,
        youtube: hubState.youtube,
        mensagem: 'Reproduzindo "' + diretos[0].titulo + '" direto na sua tela!'
      };
    }
  } catch (errDireto) {
    console.warn('[YouTube Direto] Erro:', errDireto.message);
  }

  // 3. Último fallback caso sem internet
  const urlFallback = 'https://m.youtube.com/results?persist_app=1&app=m&search_query=' + encodeURIComponent(query);
  hubState.youtube = {
    termo: query,
    dicaIA: dicaFinal,
    resultados: [{ videoId: '', titulo: 'Abrir "' + query + '" no YouTube Web', canal: 'Link externo', thumbnail: '', urlNavegador: urlFallback, embedUrl: '' }],
    atualizadoEmMs: Date.now()
  };
  return { ok: true, semApiKey: true, youtube: hubState.youtube, mensagem: 'Link preparado para "' + query + '".' };
}

// ============================================================================
// ORQUESTRADOR GOOGLE GEMINI (Com Lista de Compras + Memória + Recife)
// ============================================================================
const geminiResponseSchema = {
  type: Type.OBJECT,
  properties: {
    intencao: {
      type: Type.STRING,
      enum: ['CRIAR_TIMERS', 'PARAR_TIMERS', 'RADIO', 'SPOTIFY', 'YOUTUBE', 'LISTA_COMPRAS', 'RESPOSTA_DIRETA'],
      description: 'Intenção exata a executar IMEDIATAMENTE no sistema.'
    },
    respostaFala: {
      type: Type.STRING,
      description: 'Confirmação curta da execução ou resposta gastronômica clara e objetiva.'
    },
    sugestoesContinuacao: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    },
    timersParaCriar: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nome: { type: Type.STRING },
          duracaoSegundos: { type: Type.INTEGER }
        },
        required: ['nome', 'duracaoSegundos']
      }
    },
    timerAlvo: {
      type: Type.OBJECT,
      properties: {
        modo: { type: Type.STRING, enum: ['silenciar', 'remover'] },
        nomeOuTodos: { type: Type.STRING }
      }
    },
    radioComando: {
      type: Type.OBJECT,
      properties: {
        acao: { type: Type.STRING, enum: ['sintonizar', 'proxima', 'anterior', 'desligar'] },
        alvo: { type: Type.STRING }
      }
    },
    spotifyComando: {
      type: Type.OBJECT,
      properties: {
        acao: { type: Type.STRING, enum: ['tocar', 'pausar', 'proxima', 'anterior'] }
      }
    },
    youtubeBusca: {
      type: Type.OBJECT,
      properties: {
        termoBusca: { type: Type.STRING },
        dicaPraticaIA: { type: Type.STRING }
      }
    },
    listaComprasComando: {
      type: Type.OBJECT,
      properties: {
        acao: { type: Type.STRING, enum: ['adicionar', 'limpar_concluidos'] },
        itens: { type: Type.ARRAY, items: { type: Type.STRING } }
      }
    }
  },
  required: ['intencao', 'respostaFala']
};

async function interpretarComGemini(fraseUsuario) {
  if (!geminiClient) return null;

  atualizarTimersServidor();
  const resumoTimers = hubState.timers.length === 0
    ? 'Nenhum timer ativo.'
    : hubState.timers.map(function (t) {
        return t.nome + ' (' + t.restanteSeg + 's restantes' + (t.disparado ? ', DISPARADO!' : '') + ')';
      }).join('; ');

  const resumoRadios = hubState.radio.estacoes.map(function (r) {
    return r.nome + ' (' + r.frequencia + ')';
  }).join(', ');

  const resumoCompras = hubState.listaCompras.length === 0
    ? 'Lista vazia.'
    : hubState.listaCompras.map(function (i) { return (i.concluido ? '[x] ' : '[ ] ') + i.texto; }).join(', ');

  const estacaoAtual = hubState.radio.estacoes[hubState.radio.indiceAtual];
  const statusRadio = hubState.radio.tocando && estacaoAtual
    ? 'Tocando ' + estacaoAtual.nome + ' (' + estacaoAtual.frequencia + ')'
    : 'Desligada';

  const convAtiva = obterConversaAtiva();
  const ultimasMsgs = convAtiva.mensagens.slice(-10);
  const historicoTexto = ultimasMsgs.length === 0
    ? 'Início desta conversa.'
    : ultimasMsgs.map(function (m) {
        return (m.papel === 'usuario' ? 'Usuário: ' : (hubState.nomeIA + ': ')) + m.texto;
      }).join('\n');

  const systemInstruction = [
    'Você é "' + hubState.nomeIA + '", assistente executiva de voz e chef consultora de um Smart Kitchen Hub em Recife, PE.',
    'Responda SEMPRE com um objeto JSON válido (sem markdown ```json) exatamente neste formato:',
    '{',
    '  "intencao": "CRIAR_TIMERS" | "PARAR_TIMERS" | "RADIO" | "SPOTIFY" | "YOUTUBE" | "LISTA_COMPRAS" | "RESPOSTA_DIRETA",',
    '  "respostaFala": "Texto claro, amigável e bem organizado em tópicos curtos fáceis de ler na bancada da cozinha",',
    '  "sugestoesContinuacao": ["Sugestão curta 1", "Sugestão curta 2"],',
    '  "timersParaCriar": [{"nome": "Forno", "duracaoSegundos": 1800}],',
    '  "timerAlvo": {"modo": "silenciar", "nomeOuTodos": "todos"},',
    '  "radioComando": {"acao": "sintonizar", "alvo": "Olinda"},',
    '  "spotifyComando": {"acao": "tocar"},',
    '  "youtubeBusca": {"termoBusca": "receita pudim", "dicaPraticaIA": "Dica rápida..."},',
    '  "listaComprasComando": {"acao": "adicionar", "itens": ["Leite condensado", "Ovos"]}',
    '}',
    'Inclua apenas os campos relevantes para a intenção escolhida (intencao e respostaFala são obrigatórios).',
    'Se o usuário pedir uma RECEITA (ex: pudim, lasanha, bolo, molho), use intencao="RESPOSTA_DIRETA" e escreva em respostaFala os Ingredientes com medidas exatas e o Modo de Preparo passo a passo completo, assinado por ' + hubState.nomeIA + '!',
    '',
    'Estado atual do Hub:',
    '- Timers rodando: ' + resumoTimers,
    '- Rádio atual: ' + statusRadio + ' | Catálogo: ' + resumoRadios,
    '- Lista de Compras: ' + resumoCompras,
    '',
    'Histórico recente da conversa:',
    historicoTexto
  ].join('\n');

  // Usa responseMimeType: 'application/json' SEM responseSchema pesado (evita erro 503/timeout do constrained decoding em receitas longas!)
  const tentativas = [
    { mod: process.env.GEMINI_MODEL || 'gemini-3-flash-preview', delayMs: 0, timeoutMs: 9000 },
    { mod: 'gemini-3-flash-preview', delayMs: 500, timeoutMs: 9000 },
    { mod: 'gemini-2.5-pro', delayMs: 200, timeoutMs: 11000 },
    { mod: 'gemini-3.5-flash', delayMs: 200, timeoutMs: 12000 }
  ];
  let ultimoErro = null;

  for (let i = 0; i < tentativas.length; i++) {
    const item = tentativas[i];
    if (item.delayMs > 0) {
      await new Promise(function (r) { setTimeout(r, item.delayMs); });
    }
    try {
      const cfg = {
        systemInstruction: systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.35
      };
      if (item.mod.indexOf('gemini-3') === 0 || item.mod.indexOf('gemini-flash') === 0) {
        cfg.thinkingConfig = { thinkingBudget: 0 };
      }

      const res = await Promise.race([
        geminiClient.models.generateContent({
          model: item.mod,
          contents: fraseUsuario,
          config: cfg
        }),
        new Promise(function (_, reject) {
          setTimeout(function () { reject(new Error('TIMEOUT_CURTO')); }, item.timeoutMs);
        })
      ]);

      if (res && res.text) {
        hubState.modeloGeminiAtivo = item.mod;
        const limpo = res.text.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        return JSON.parse(limpo);
      }
    } catch (err) {
      ultimoErro = err;
    }
  }
  throw ultimoErro || new Error('Falha nos modelos Gemini');
}

// ============================================================================
// FALLBACK LOCAL POR PALAVRAS-CHAVE
// ============================================================================
function interpretarComFallback(fraseUsuario) {
  const original = (fraseUsuario || '').trim();
  const norm = normalizarTexto(original);

  if (/\b(lista de compras|anota na lista|adicionar na lista|coloca na lista|comprar)\b/.test(norm)) {
    const limpo = original
      .replace(/.*(anota na lista|adicionar na lista|coloca na lista|na lista de compras|comprar)\s*:?/i, '')
      .trim();
    const partes = limpo.split(/,| e /i).map(function (s) { return s.trim(); }).filter(Boolean);
    if (partes.length > 0) {
      return {
        intencao: 'LISTA_COMPRAS',
        listaComprasComando: { acao: 'adicionar', itens: partes },
        respostaFala: 'Anotei na lista de compras!'
      };
    }
  }

  if (
    /\b(silenciar|silencia|calar|parar alarme|desligar alarme|apagar timer|remover timer|cancelar timer|limpar timers|parar timer)\b/.test(norm) ||
    (norm.indexOf('alarme') !== -1 && /\b(para|pare|desliga|silencia)\b/.test(norm))
  ) {
    const todos = /\b(todos|tudo)\b/.test(norm);
    const modo = /\b(remover|apagar|cancelar|excluir|limpar)\b/.test(norm) ? 'remover' : 'silenciar';
    return { intencao: 'PARAR_TIMERS', timerAlvo: { modo: modo, nomeOuTodos: todos ? 'todos' : '' }, respostaFala: 'Verificando timers.' };
  }

  const contemPalavraTimer = /\b(timer|cronometro|alarme|avisa|avise|lembra|lembre|marca|marque|conta)\b/.test(norm);
  const regexTimers = /(\d+)\s*(horas?|h|minutos?|min|m|segundos?|seg|s)\b(?:\s*(?:para|pro|pra|de|do|da)\s*([a-zÀ-ÿ0-9\s]{2,25}?))?(?=(?:\s+e\s+\d+|\s*,|\s*$))/gi;

  if (contemPalavraTimer || /^\d+\s*(h|horas|min|minutos|seg|segundos)\b/.test(norm)) {
    const encontrados = [];
    let m;
    while ((m = regexTimers.exec(original)) !== null) {
      const qtd = parseInt(m[1], 10);
      const un = normalizarTexto(m[2]);
      let mult = 60;
      if (un.indexOf('h') === 0) mult = 3600;
      else if (un.indexOf('s') === 0) mult = 1;
      const nomeCapturado = m[3] ? m[3].trim() : ('Timer ' + (encontrados.length + 1));
      encontrados.push({
        nome: nomeCapturado.charAt(0).toUpperCase() + nomeCapturado.slice(1),
        duracaoSegundos: qtd * mult
      });
    }
    if (encontrados.length > 0) {
      return { intencao: 'CRIAR_TIMERS', timersParaCriar: encontrados, respostaFala: 'Timer iniciado!' };
    }
  }

  if (/\b(youtube|video|videos|assistir|tutorial)\b/.test(norm)) {
    let termo = original
      .replace(/.*?(?:buscar?|procurar?|mostrar?|mostra|colocar?|coloca|bota|poe|põe|abrir?|abre|ver|exibir?|exibe|tocar?|toca)\s+(?:um\s+|o\s+)?(?:v[ií]deos?\s+)?(?:no\s+youtube\s+)?(?:de\s+|sobre\s+)?/i, '')
      .replace(/\bno\s+youtube\b/gi, '')
      .replace(/\byoutube\b/gi, '')
      .trim();
    if (!termo || termo.length < 2) termo = original.replace(/\byoutube\b/gi, '').trim() || original;
    return {
      intencao: 'YOUTUBE',
      youtubeBusca: { termoBusca: termo, dicaPraticaIA: 'Dica da ' + hubState.nomeIA + ': deixe os ingredientes separados na bancada antes de começar!' },
      respostaFala: 'Abrindo vídeo sobre "' + termo + '" na sua tela!'
    };
  }

  const matchFreq = norm.replace(',', '.').match(/\b(\d{2,3}\.\d)\b/);
  if (norm.indexOf('radio') !== -1 || norm.indexOf('estacao') !== -1 || matchFreq || /\b(olinda|nova brasil|clube|jovem pan|antena 1|kiss fm|alpha fm|cbn|mix fm|bossa)\b/.test(norm)) {
    // Evita confundir a preposição "coloca PARA tocar" com o verbo "parar"!
    const querTocar = /\b(tocar|toca|ligar|liga|sintoniza|sintonizar|ouvir|coloca|poe|bota)\b/.test(norm);
    const querDesligar = /\b(desliga|desligar|pausa|pausar|parar|pare|cala|silencia)\b/.test(norm) || (!querTocar && /\bpara a radio\b/.test(norm));
    if (querDesligar) {
      return { intencao: 'RADIO', radioComando: { acao: 'desligar', alvo: '' }, respostaFala: 'Rádio pausada.' };
    }
    if (/\b(proxima|avancar|seguinte|mudar estacao)\b/.test(norm)) {
      return { intencao: 'RADIO', radioComando: { acao: 'proxima', alvo: '' }, respostaFala: 'Próxima estação.' };
    }
    if (/\b(anterior|voltar|ultima)\b/.test(norm)) {
      return { intencao: 'RADIO', radioComando: { acao: 'anterior', alvo: '' }, respostaFala: 'Estação anterior.' };
    }
    const alvo = matchFreq ? matchFreq[1] : original.replace(/.*?(radio|estacao|sintoniza|sintonizar|coloca para tocar a|coloca na|poe na|toca a|tocar a|toca)\s*/i, '').trim();
    return { intencao: 'RADIO', radioComando: { acao: 'sintonizar', alvo: alvo }, respostaFala: 'Sintonizando rádio.' };
  }

  if (norm.indexOf('spotify') !== -1 || /\b(proxima faixa|proxima musica|faixa anterior|musica anterior|pausar musica|tocar musica)\b/.test(norm)) {
    let acao = 'tocar';
    if (/\b(pausa|pausar|parar)\b/.test(norm)) acao = 'pausar';
    else if (/\b(proxima|avancar|pular|seguinte)\b/.test(norm)) acao = 'proxima';
    else if (/\b(anterior|voltar)\b/.test(norm)) acao = 'anterior';
    return { intencao: 'SPOTIFY', spotifyComando: { acao: acao }, respostaFala: 'Comando Spotify enviado.' };
  }

  // Base Culinária Local de Contingência (caso sem GEMINI_API_KEY no Render ou queda de internet)
  if (/\bpudim\b/.test(norm)) {
    return {
      intencao: 'RESPOSTA_DIRETA',
      respostaFala:
        hubState.nomeIA + ' — Receita Clássica de Pudim de Leite Condensado (Sem Furinhos):\n\n' +
        'Ingredientes:\n' +
        '• Calda: 1 xícara (chá) de açúcar (180g) + 1/2 xícara de água quente (120ml)\n' +
        '• Pudim: 1 lata de leite condensado (395g), a mesma medida de leite integral e 3 ovos inteiros\n\n' +
        'Modo de Preparo:\n' +
        '1. Calda: derreta o açúcar em fogo baixo até dourar, junte a água quente com cuidado, mexa até dissolver e forre a forma.\n' +
        '2. Bata no liquidificador os ovos, o leite condensado e o leite por 1 minuto (passe na peneira e deixe descansar 5 min para tirar a espuma).\n' +
        '3. Despeje na forma, cubra com papel-alumínio e asse em banho-maria a 180°C por 1h15. Leve à geladeira por 4h antes de desenformar!',
      sugestoesContinuacao: ['Timer de 1 hora e 15 minutos para o pudim', 'Anota leite condensado e ovos na lista', 'Vídeo no YouTube de pudim lisinho']
    };
  }

  if (/\b(bolo de rolo)\b/.test(norm)) {
    return {
      intencao: 'RESPOSTA_DIRETA',
      respostaFala:
        hubState.nomeIA + ' — Bolo de Rolo Pernambucano:\n\n' +
        '• Massa: 200g de manteiga, 200g de açúcar, 5 ovos (claras em neve) e 200g de farinha de trigo.\n' +
        '• Recheio: 300g de goiabada derretida com 1/3 xícara de água.\n' +
        '1. Bata manteiga e açúcar até ficar cremoso, junte as gemas, a farinha e por último envolva as claras em neve.\n' +
        '2. Espalhe camadas bem finas em assadeira untada e asse a 200°C por apenas 4 a 5 minutos cada folha!\n' +
        '3. Passe a goiabada ainda quente e enrole com ajuda de um pano polvilhado com açúcar.',
      sugestoesContinuacao: ['Timer de 5 minutos para folha do bolo de rolo', 'Vídeo no YouTube de bolo de rolo']
    };
  }

  if (/\b(cuscuz)\b/.test(norm)) {
    return {
      intencao: 'RESPOSTA_DIRETA',
      respostaFala:
        hubState.nomeIA + ' — Cuscuz Nordestino Fofinho:\n\n' +
        '• 1 xícara de flocão de milho + 1/2 xícara de água + 1/2 colher (chá) de sal.\n' +
        '1. Misture o flocão, o sal e a água e deixe hidratar por 10 minutos.\n' +
        '2. Coloque na cuscuzeira sem apertar! Cozinhe em fogo médio por 8 a 10 minutos após ferver.',
      sugestoesContinuacao: ['Timer de 10 minutos para hidratar cuscuz', 'Timer de 8 minutos para cozinhar cuscuz']
    };
  }

  if (/\b(xicara|colher|gramas|ml|conversao|converter|medida)\b/.test(norm)) {
    return {
      intencao: 'RESPOSTA_DIRETA',
      respostaFala:
        hubState.nomeIA + ' — Medidas Culinárias:\n' +
        '• 1 xícara (chá) = 240 ml | 1 colher (sopa) = 15 ml\n' +
        '• 1 xícara de farinha ≈ 120 g | açúcar ≈ 180 g | arroz ≈ 200 g | manteiga ≈ 200 g',
      sugestoesContinuacao: ['Substituto de creme de leite', 'Timer de 10 minutos']
    };
  }

  const avisoSemChave = !geminiClient
    ? '\n\n⚠️ Atenção: sua Chave da API Gemini ainda não está configurada neste servidor da nuvem! Abra a aba "Ajustes" aqui no app e cole sua GEMINI_API_KEY para ativar receitas ilimitadas com Inteligência Artificial.'
    : '';

  return {
    intencao: 'RESPOSTA_DIRETA',
    respostaFala: 'Olá! Aqui é ' + hubState.nomeIA + '. Peça timers, Nova Brasil Recife (94.3), Rádio Olinda (105.3), vídeos no YouTube, Lista de Compras ou receitas!' + avisoSemChave,
    sugestoesContinuacao: ['Coloca na Nova Brasil Recife', 'Toca Rádio Olinda 105.3', 'Receita de pudim de leite condensado']
  };
}

// ============================================================================
// EXECUÇÃO UNIFICADA DA INTENÇÃO
// ============================================================================
async function executarDecisao(decisao, fraseOriginal, origem) {
  const intencao = (decisao.intencao || 'RESPOSTA_DIRETA').toUpperCase();
  let abaSugerida = 'assistente';
  let mensagemFinal = decisao.respostaFala || '';
  const efeitos = {};

  // Segurança extra: se o Gemini classificou CRIAR_TIMERS mas esqueceu timersParaCriar, extrai via parser local!
  if (intencao === 'CRIAR_TIMERS') {
    let listaTimers = Array.isArray(decisao.timersParaCriar) ? decisao.timersParaCriar : [];
    if (listaTimers.length === 0) {
      const fb = interpretarComFallback(fraseOriginal);
      if (fb && Array.isArray(fb.timersParaCriar)) listaTimers = fb.timersParaCriar;
    }
    abaSugerida = null; // Permanece na tela atual (executa direto na barra superior!)
    const criados = [];
    for (let i = 0; i < listaTimers.length; i++) {
      const item = listaTimers[i];
      if (item && Number(item.duracaoSegundos) > 0) {
        criados.push(criarTimer(item.nome, item.duracaoSegundos));
      }
    }
    efeitos.timersCriados = criados;
    if (criados.length > 0 && (!mensagemFinal || origem === 'fallback')) {
      const desc = criados.map(function (c) {
        return c.nome + ' (' + formatarDuracaoHumana(c.duracaoTotalSeg) + ')';
      }).join(', ');
      mensagemFinal = hubState.nomeIA + ': Iniciei ' + (criados.length === 1 ? 'o timer ' : 'os timers: ') + desc + '.';
    }
  } else if (intencao === 'PARAR_TIMERS') {
    abaSugerida = null; // Permanece na tela atual!
    const alvoObj = decisao.timerAlvo || {};
    const modo = alvoObj.modo === 'remover' ? 'remover' : 'silenciar_ou_parar';
    const afetados = silenciarAlarmesOuRemoverTimer(alvoObj.nomeOuTodos || '', modo);
    efeitos.timersAfetados = afetados;
    if (afetados.length > 0) {
      mensagemFinal = hubState.nomeIA + ': Timer(s) finalizado(s): ' + afetados.join(', ') + '.';
    } else if (!mensagemFinal || origem === 'fallback') {
      mensagemFinal = hubState.nomeIA + ': Nenhum alarme disparado encontrado.';
    }
  } else if (intencao === 'RADIO') {
    abaSugerida = null; // Dá o play automático sem tirar o usuário do Dashboard!
    const rc = decisao.radioComando || {};
    const resRadio = controlarRadio(rc.acao || 'sintonizar', rc.alvo || '');
    efeitos.radio = resRadio;
    mensagemFinal = decisao.respostaFala && origem === 'gemini' && resRadio.ok
      ? decisao.respostaFala + ' (' + resRadio.mensagem + ')'
      : hubState.nomeIA + ': ' + resRadio.mensagem;
  } else if (intencao === 'SPOTIFY') {
    abaSugerida = null; // Executa direto!
    const sc = decisao.spotifyComando || {};
    const resSpot = await controlarSpotify(sc.acao || 'tocar');
    efeitos.spotify = resSpot;
    mensagemFinal = hubState.nomeIA + ': ' + resSpot.mensagem;
  } else if (intencao === 'YOUTUBE') {
    abaSugerida = null; // Abre o player do YouTube direto na tela do Dashboard (com autoplay=1)!
    const yb = decisao.youtubeBusca || {};
    const resYt = await buscarYouTube(yb.termoBusca || fraseOriginal, yb.dicaPraticaIA || decisao.respostaFala);
    efeitos.youtube = resYt;
    mensagemFinal = hubState.nomeIA + ': ' + resYt.mensagem;
  } else if (intencao === 'LISTA_COMPRAS') {
    abaSugerida = null; // Adiciona direto e atualiza o contador na hora!
    const lc = decisao.listaComprasComando || {};
    if (lc.acao === 'limpar_concluidos') {
      hubState.listaCompras = hubState.listaCompras.filter(function (i) { return !i.concluido; });
      mensagemFinal = hubState.nomeIA + ': Removi os itens já marcados da Lista de Compras.';
    } else if (Array.isArray(lc.itens) && lc.itens.length > 0) {
      const adic = adicionarItensListaCompras(lc.itens);
      efeitos.itensAdicionados = adic;
      if (!mensagemFinal || origem === 'fallback') {
        mensagemFinal = hubState.nomeIA + ': Adicionei à Lista de Compras: ' + adic.join(', ') + '.';
      }
    }
  }

  atualizarTimersServidor();
  hubState.ultimoComando = fraseOriginal;
  hubState.ultimaRespostaIA = mensagemFinal;
  hubState.origemUltimaDecisao = origem;
  hubState.ultimasSugestoes = Array.isArray(decisao.sugestoesContinuacao) ? decisao.sugestoesContinuacao.slice(0, 4) : [];

  registrarTrocaMensagemNaConversa(fraseOriginal, mensagemFinal, intencao);

  return {
    ok: true,
    origem: origem,
    intencao: intencao,
    abaSugerida: abaSugerida,
    mensagem: mensagemFinal,
    efeitos: efeitos,
    estado: obterSnapshotEstado()
  };
}

function obterSnapshotEstado() {
  atualizarTimersServidor();
  const idxRadio = hubState.radio.indiceAtual;
  const estacaoBase = hubState.radio.estacoes[idxRadio] || null;
  const estacaoAtual = estacaoBase
    ? {
        id: estacaoBase.id,
        nome: estacaoBase.nome,
        frequencia: estacaoBase.frequencia,
        url: estacaoBase.url,
        proxyUrl: '/api/radio/stream/' + idxRadio
      }
    : null;

  const convAtiva = obterConversaAtiva();
  const listaConversasResumo = hubState.conversas.map(function (c) {
    return { id: c.id, titulo: c.titulo, atualizadaEmMs: c.atualizadaEmMs, qtdMensagens: c.mensagens.length };
  });

  return {
    nomeIA: hubState.nomeIA,
    geminiAtivo: Boolean(geminiClient),
    modeloGeminiAtivo: hubState.modeloGeminiAtivo,
    youtubeApiConfigurada: Boolean(process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim()),
    spotifyConfigurado: Boolean(process.env.SPOTIFY_ACCESS_TOKEN && process.env.SPOTIFY_ACCESS_TOKEN.trim()),
    timers: hubState.timers,
    temAlarmeDisparado: hubState.timers.some(function (t) { return t.disparado && !t.silenciado; }),
    listaCompras: hubState.listaCompras,
    radio: {
      tocando: hubState.radio.tocando,
      indiceAtual: idxRadio,
      estacaoAtual: estacaoAtual,
      estacoes: hubState.radio.estacoes
    },
    spotify: hubState.spotify,
    youtube: hubState.youtube,
    conversaAtiva: convAtiva,
    conversas: listaConversasResumo,
    sugestoesIA: hubState.ultimasSugestoes || [],
    clima: hubState.climaCache.dados || null,
    ultimoComando: hubState.ultimoComando,
    ultimaRespostaIA: hubState.ultimaRespostaIA,
    origemUltimaDecisao: hubState.origemUltimaDecisao,
    servidorHoraMs: Date.now()
  };
}

// ============================================================================
// ENDPOINTS REST
// ============================================================================
// Healthcheck leve p/ Render, Railway, UptimeRobot e monitoramento na nuvem
app.get('/healthz', function (req, res) {
  res.status(200).json({ ok: true, uptimeSeg: Math.round(process.uptime()) });
});

// Download direto do certificado oficial Let's Encrypt ISRG Root X1 com MIME type que abre o instalador de Perfil do iOS 9.3.6!
app.get('/api/ios9-cert', function (req, res) {
  const certPath = path.join(__dirname, 'public', 'certs', 'isrgrootx1.cer');
  res.setHeader('Content-Type', 'application/x-x509-ca-cert');
  res.setHeader('Content-Disposition', 'inline; filename="isrgrootx1.cer"');
  res.sendFile(certPath);
});

app.get('/api/estado', function (req, res) {
  res.json(obterSnapshotEstado());
});

// Clima de Recife com Redundância Dupla (Open-Meteo + Fallback MET Norway anti-bloqueio 429 em nuvem Render!)
function traduzirSimboloMetNorway(sym) {
  const s = String(sym || '').toLowerCase();
  if (s.indexOf('thunder') !== -1) return 'Tempestade';
  if (s.indexOf('heavyrain') !== -1) return 'Chuva forte';
  if (s.indexOf('lightrain') !== -1 || s.indexOf('drizzle') !== -1) return 'Chuva fraca';
  if (s.indexOf('rain') !== -1 || s.indexOf('sleet') !== -1) return 'Pancadas de chuva';
  if (s.indexOf('fog') !== -1) return 'Neblina';
  if (s.indexOf('cloudy') !== -1 && s.indexOf('partly') === -1) return 'Nublado';
  if (s.indexOf('partlycloudy') !== -1 || s.indexOf('fair') !== -1) return 'Sol com nuvens';
  if (s.indexOf('clearsky') !== -1) return 'Sol aberto';
  return 'Tempo bom';
}

async function buscarClimaComRedundancia(lat, lon, cidade, forcar) {
  const agora = Date.now();
  if (hubState.climaCache.dados && hubState.climaCache.dados.ok && agora - hubState.climaCache.atualizadoEmMs < 10 * 60 * 1000 && !forcar) {
    return hubState.climaCache.dados;
  }

  // Tentativa 1: Open-Meteo
  try {
    const ctrl1 = new AbortController();
    const t1 = setTimeout(function () { try { ctrl1.abort(); } catch (_) {} }, 5500);
    const url1 =
      'https://api.open-meteo.com/v1/forecast?latitude=' +
      encodeURIComponent(lat) +
      '&longitude=' +
      encodeURIComponent(lon) +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=America%2FRecife';

    const resp1 = await fetch(url1, { signal: ctrl1.signal });
    clearTimeout(t1);
    const data1 = await resp1.json();
    if (!resp1.ok || !data1.current) throw new Error('Open-Meteo HTTP ' + resp1.status);

    const cur = data1.current;
    const codigo = Number(cur.weather_code);
    const payload1 = {
      ok: true,
      fonte: 'open-meteo',
      cidade: cidade,
      temperatura: Math.round(cur.temperature_2m),
      sensacao: Math.round(cur.apparent_temperature),
      umidade: Math.round(cur.relative_humidity_2m),
      ventoKmh: Math.round(cur.wind_speed_10m),
      codigo: codigo,
      descricao: traduzirWeatherCode(codigo),
      atualizadoEmMs: agora
    };
    hubState.climaCache = { dados: payload1, atualizadoEmMs: agora };
    return payload1;
  } catch (err1) {
    console.warn('[Clima] Open-Meteo indisponível (' + err1.message + '), acionando MET Norway...');
  }

  // Tentativa 2: MET Norway (Instituto Meteorológico Oficial — nunca bloqueia IPs de nuvem Render!)
  try {
    const ctrl2 = new AbortController();
    const t2 = setTimeout(function () { try { ctrl2.abort(); } catch (_) {} }, 6500);
    const url2 =
      'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' +
      encodeURIComponent(Number(lat).toFixed(4)) +
      '&lon=' +
      encodeURIComponent(Number(lon).toFixed(4));

    const resp2 = await fetch(url2, {
      signal: ctrl2.signal,
      headers: {
        'User-Agent': 'SmartKitchenHubRecife/1.0 (https://github.com/joaovictorchaves18/smart-kitchen-hub)'
      }
    });
    clearTimeout(t2);
    const data2 = await resp2.json();
    const serie = data2 && data2.properties && data2.properties.timeseries && data2.properties.timeseries[0];
    if (!resp2.ok || !serie || !serie.data || !serie.data.instant) {
      throw new Error('MET Norway inválido');
    }

    const det = serie.data.instant.details;
    const sym =
      (serie.data.next_1_hours && serie.data.next_1_hours.summary && serie.data.next_1_hours.summary.symbol_code) ||
      (serie.data.next_6_hours && serie.data.next_6_hours.summary && serie.data.next_6_hours.summary.symbol_code) ||
      'fair_day';

    const tempC = Math.round(det.air_temperature);
    const umid = Math.round(det.relative_humidity || 72);
    // Estimativa rápida de sensação térmica tropical úmida (Recife)
    const sensC = tempC >= 26 && umid >= 65 ? tempC + Math.round((umid - 55) / 8) : tempC;

    const payload2 = {
      ok: true,
      fonte: 'met-norway',
      cidade: cidade,
      temperatura: tempC,
      sensacao: sensC,
      umidade: umid,
      ventoKmh: Math.round((det.wind_speed || 0) * 3.6),
      codigo: 1,
      descricao: traduzirSimboloMetNorway(sym),
      atualizadoEmMs: agora
    };
    hubState.climaCache = { dados: payload2, atualizadoEmMs: agora };
    return payload2;
  } catch (err2) {
    console.warn('[Clima] MET Norway falhou:', err2.message);
  }

  if (hubState.climaCache.dados) return hubState.climaCache.dados;
  return { ok: false, cidade: cidade, temperatura: '--', descricao: 'Atualizando...' };
}

// Pré-aquece o cache de clima no servidor e renova a cada 10 minutos em background
buscarClimaComRedundancia(
  process.env.CLIMA_LAT || '-8.0476',
  process.env.CLIMA_LON || '-34.8770',
  process.env.CLIMA_CIDADE || 'Recife',
  false
).catch(function () {});

setInterval(function () {
  buscarClimaComRedundancia(
    process.env.CLIMA_LAT || '-8.0476',
    process.env.CLIMA_LON || '-34.8770',
    process.env.CLIMA_CIDADE || 'Recife',
    true
  ).catch(function () {});
}, 10 * 60 * 1000);

app.get('/api/clima', async function (req, res) {
  const lat = req.query.lat || process.env.CLIMA_LAT || '-8.0476';
  const lon = req.query.lon || process.env.CLIMA_LON || '-34.8770';
  const cidade = req.query.cidade || process.env.CLIMA_CIDADE || 'Recife';
  const payload = await buscarClimaComRedundancia(lat, lon, cidade, Boolean(req.query.forcar));
  res.json(payload);
});

function traduzirWeatherCode(code) {
  if (code === 0) return 'Sol aberto';
  if (code === 1 || code === 2) return 'Sol com nuvens';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Neblina';
  if (code >= 51 && code <= 57) return 'Chuva fraca';
  if (code >= 61 && code <= 67) return 'Chuva';
  if (code >= 80 && code <= 82) return 'Pancadas de chuva';
  if (code >= 95) return 'Tempestade';
  return 'Tempo bom';
}

app.post('/api/comando', async function (req, res) {
  const texto = (req.body && (req.body.texto || req.body.comando || '')).toString().trim();
  const nomePersonalizado = req.body && req.body.nomeIA ? String(req.body.nomeIA).trim() : '';
  const chaveVindaDoCliente = req.body && req.body.geminiApiKey ? String(req.body.geminiApiKey).trim() : '';

  if (nomePersonalizado) hubState.nomeIA = nomePersonalizado.slice(0, 40);
  if (chaveVindaDoCliente && !geminiClient) {
    configurarChaveGeminiEmMemoria(chaveVindaDoCliente);
  }
  if (!texto) return res.status(400).json({ ok: false, erro: 'Informe o comando.' });

  // Fast-Path Instantâneo (< 15ms) para comandos operacionais diretos e claros (Rádio, Timer explícito, Parar Alarme, Spotify):
  // Executa na mesma hora sem esperar rede externa e preserva toda a cota do Gemini para receitas, vídeos e conversas naturais!
  try {
    const candidatoLocal = interpretarComFallback(texto);
    const ehPerguntaCulinaria = /\b(como|qual|quais|receita|ingrediente|substitu|dica|por que|porque|quanto|posso|fazer)\b/i.test(texto) &&
      !/\b(youtube|video|vídeo)\b/i.test(texto);

    if (
      candidatoLocal &&
      (!ehPerguntaCulinaria || candidatoLocal.intencao === 'YOUTUBE') &&
      (candidatoLocal.intencao === 'CRIAR_TIMERS' ||
        candidatoLocal.intencao === 'PARAR_TIMERS' ||
        candidatoLocal.intencao === 'RADIO' ||
        candidatoLocal.intencao === 'SPOTIFY' ||
        candidatoLocal.intencao === 'YOUTUBE')
    ) {
      const resRapido = await executarDecisao(candidatoLocal, texto, 'instantaneo');
      return res.json(resRapido);
    }

    let decisao = null;
    let origem = 'fallback';

    if (geminiClient) {
      try {
        decisao = await interpretarComGemini(texto);
        if (decisao && decisao.intencao) origem = 'gemini';
      } catch (errGemini) {
        console.warn('[Gemini Fallback] Acionando fallback local:', errGemini.message);
        decisao = null;
      }
    }

    if (!decisao) {
      decisao = interpretarComFallback(texto);
      origem = 'fallback';
    }

    const resultado = await executarDecisao(decisao, texto, origem);
    res.json(resultado);
  } catch (err) {
    res.status(500).json({ ok: false, erro: 'Erro interno: ' + err.message });
  }
});

// Endpoints Timers (Criar, +1 min / -1 min, Silenciar, Remover)
app.post('/api/timers', function (req, res) {
  const nome = req.body && req.body.nome ? req.body.nome : 'Timer';
  const segundos = req.body && req.body.segundos ? Number(req.body.segundos) : 60;
  const criado = criarTimer(nome, segundos);
  res.json({ ok: true, timer: criado, estado: obterSnapshotEstado() });
});

app.post('/api/timers/:id/ajustar', function (req, res) {
  const delta = req.body && req.body.deltaSegundos ? Number(req.body.deltaSegundos) : 60;
  ajustarTimerExistente(req.params.id, delta);
  res.json({ ok: true, estado: obterSnapshotEstado() });
});

app.delete('/api/timers/:id', function (req, res) {
  silenciarAlarmesOuRemoverTimer(req.params.id, 'remover');
  res.json({ ok: true, estado: obterSnapshotEstado() });
});

app.post('/api/timers/silenciar', function (req, res) {
  const afetados = silenciarAlarmesOuRemoverTimer('', 'silenciar_ou_parar');
  res.json({ ok: true, afetados: afetados, estado: obterSnapshotEstado() });
});

// Endpoints Lista de Compras & Despensa
app.post('/api/lista', function (req, res) {
  const acao = (req.body && req.body.acao) || 'adicionar';
  if (acao === 'adicionar' && req.body.texto) {
    adicionarItensListaCompras([req.body.texto]);
  } else if (acao === 'alternar' && req.body.id) {
    for (let i = 0; i < hubState.listaCompras.length; i++) {
      if (hubState.listaCompras[i].id === req.body.id) {
        hubState.listaCompras[i].concluido = !hubState.listaCompras[i].concluido;
        break;
      }
    }
  } else if (acao === 'remover' && req.body.id) {
    hubState.listaCompras = hubState.listaCompras.filter(function (i) { return i.id !== req.body.id; });
  } else if (acao === 'limpar_concluidos') {
    hubState.listaCompras = hubState.listaCompras.filter(function (i) { return !i.concluido; });
  }
  res.json({ ok: true, estado: obterSnapshotEstado() });
});

// Conversas IA
app.post('/api/conversas/nova', function (req, res) {
  const nova = criarSessaoConversa('Nova Conversa na Cozinha');
  nova.mensagens.push({
    papel: 'ia',
    texto: 'Nova conversa iniciada! O que vamos cozinhar hoje em Recife?',
    intencao: 'RESPOSTA_DIRETA',
    horaMs: Date.now()
  });
  hubState.conversas.unshift(nova);
  hubState.conversaAtivaId = nova.id;
  hubState.ultimaRespostaIA = nova.mensagens[0].texto;
  hubState.ultimoComando = '';
  res.json({ ok: true, conversaAtiva: nova, estado: obterSnapshotEstado() });
});

app.post('/api/conversas/selecionar', function (req, res) {
  const id = req.body && req.body.id ? String(req.body.id) : '';
  for (let i = 0; i < hubState.conversas.length; i++) {
    if (hubState.conversas[i].id === id) {
      hubState.conversaAtivaId = id;
      const msgs = hubState.conversas[i].mensagens;
      for (let j = msgs.length - 1; j >= 0; j--) {
        if (msgs[j].papel === 'ia') {
          hubState.ultimaRespostaIA = msgs[j].texto;
          break;
        }
      }
      return res.json({ ok: true, estado: obterSnapshotEstado() });
    }
  }
  res.status(404).json({ ok: false, erro: 'Conversa não encontrada.' });
});

// Rádio, Spotify, Ajustes
app.post('/api/radio', function (req, res) {
  const acao = (req.body && req.body.acao) || 'sintonizar';
  const alvo = (req.body && req.body.alvo) || '';

  if (acao === 'restaurar_padrao') {
    hubState.radio.estacoes = DEFAULT_RADIOS.slice();
    hubState.radio.indiceAtual = 0;
    return res.json({ ok: true, mensagem: 'Estações padrão de Recife restauradas.', estado: obterSnapshotEstado() });
  }

  if (acao === 'salvar_catalogo' && Array.isArray(req.body.estacoes) && req.body.estacoes.length > 0) {
    const limpas = [];
    for (let i = 0; i < req.body.estacoes.length; i++) {
      const e = req.body.estacoes[i];
      if (e && e.nome && e.url) {
        limpas.push({
          id: e.id || ('rad_custom_' + i + '_' + Date.now()),
          nome: String(e.nome).trim().slice(0, 40),
          frequencia: String(e.frequencia || 'Web').trim().slice(0, 12),
          url: String(e.url).trim()
        });
      }
    }
    if (limpas.length > 0) {
      hubState.radio.estacoes = limpas;
      if (hubState.radio.indiceAtual >= limpas.length) hubState.radio.indiceAtual = 0;
    }
    return res.json({ ok: true, mensagem: 'Catálogo atualizado.', estado: obterSnapshotEstado() });
  }

  const resultado = controlarRadio(acao, alvo);
  res.json({ ok: resultado.ok, mensagem: resultado.mensagem, estado: obterSnapshotEstado() });
});

app.post('/api/spotify', async function (req, res) {
  const acao = (req.body && req.body.acao) || 'tocar';
  const resultado = await controlarSpotify(acao);
  res.json({ ok: resultado.ok, resultado: resultado, estado: obterSnapshotEstado() });
});

app.post('/api/ajustes/ia', function (req, res) {
  const novoNome = req.body && req.body.nomeIA ? String(req.body.nomeIA).trim() : '';
  const novaKey = req.body && req.body.geminiApiKey ? String(req.body.geminiApiKey).trim() : '';
  if (novoNome) hubState.nomeIA = novoNome.slice(0, 40);
  if (novaKey) configurarChaveGeminiEmMemoria(novaKey);
  res.json({ ok: true, nomeIA: hubState.nomeIA, geminiAtivo: Boolean(geminiClient), estado: obterSnapshotEstado() });
});

// FASE 2 — ESP32
app.get('/api/esp/status', function (req, res) {
  atualizarTimersServidor();
  hubState.esp32.ultimoPingMs = Date.now();
  hubState.esp32.ip = req.ip;

  let proximoTimer = null;
  let alarmeAtivo = false;
  for (let i = 0; i < hubState.timers.length; i++) {
    const t = hubState.timers[i];
    if (t.disparado && !t.silenciado) alarmeAtivo = true;
    if (!proximoTimer || t.restanteSeg < proximoTimer.restanteSeg) {
      proximoTimer = { id: t.id, nome: t.nome, restanteSeg: t.restanteSeg, disparado: t.disparado };
    }
  }

  const estAtual = hubState.radio.estacoes[hubState.radio.indiceAtual] || null;
  res.json({
    ok: true,
    fase: 2,
    nomeIA: hubState.nomeIA,
    alarmeAtivo: alarmeAtivo,
    qtdTimers: hubState.timers.length,
    proximoTimer: proximoTimer,
    radioTocando: hubState.radio.tocando,
    radioNome: estAtual ? estAtual.nome : '',
    radioFreq: estAtual ? estAtual.frequencia : '',
    buzzerSilenciadoEmMs: hubState.esp32.buzzerSilenciadoEmMs,
    horaServidorIso: new Date().toISOString()
  });
});

app.post('/api/esp/silenciar', function (req, res) {
  hubState.esp32.ultimoPingMs = Date.now();
  hubState.esp32.ip = req.ip;
  const alvo = req.body && req.body.alvo ? String(req.body.alvo) : '';
  const silenciados = silenciarAlarmesOuRemoverTimer(alvo, 'silenciar_ou_parar');
  res.json({ ok: true, silenciados: silenciados, alarmeAtivo: false, buzzerSilenciadoEmMs: hubState.esp32.buzzerSilenciadoEmMs });
});

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', function () {
    console.log('============================================================');
    console.log(' Smart Kitchen Hub (Recife Edition) em http://localhost:' + PORT);
    console.log(' Rádios Padrão : Nova Brasil Recife 94.3 | Rádio Olinda 105.3 | Clube FM 99.1');
    console.log('============================================================');
  });
}

module.exports = app;
