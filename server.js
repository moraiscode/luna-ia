"use strict";
/**
 * Servidor do Mascote Chat IA (Luna CFN) - Node 18+ nativo, sem dependências.
 *
 * Motor: Google Gemini (Free Tier). Projeto standalone derivado do código-fonte
 * Assistente virtual com chat integrado e melhorias de
 * RAG, calendário, estrutura institucional, cache e formatação, mas mantendo
 * o Gemini como motor de IA (a versão da intranet usa Amazon Bedrock/IA do CFN).
 *
 * Economia de tokens (é o que mantém o custo baixo):
 * - RAG local: lê api/indice-ia.json (catálogo da intranet) e injeta apenas os
 *   serviços relevantes para a pergunta, sem mandar o catálogo inteiro.
 * - Cache LRU em memória (resposta repetida não chama o Gemini).
 * - Rate limiter (10 req/min por IP), janela de contexto compacta (últimas 6
 *   mensagens truncadas), MAX_TOKENS de saída e fontes externas cacheadas.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const ROOT = __dirname;

try {
  for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (_) { /* sem .env */ }

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "127.0.0.1";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "*";
/* Mobile Gemini — chave free tier. A chave vive no .env (não versionado). */
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
const MAX_TOKENS = Number(process.env.MAX_TOKENS || 800); // teto de tokens por resposta

/* Índice RAG: procura em api/indice-ia.json (deploy) ou indice-ia.json (raiz). */
const INDEX_CANDIDATES = [
  process.env.INDEX_PATH,
  path.join(ROOT, "api", "indice-ia.json"),
  path.join(ROOT, "indice-ia.json"),
].filter(Boolean);

const SYSTEM_PROMPT =
  "Você é a Luna, mascote da intranet do CFN (Conselho Federal de Nutrição). " +
  "Responda em português do Brasil, curta (até 3 frases), prestativa e calorosa, em texto puro: " +
  "sem **negrito**, sem ## títulos e sem crases; listas com um item por linha. " +
  "Cite o nome do serviço e a URL exata quando vierem do catálogo; sem catálogo, NÃO invente nome nem URL de serviço. " +
  "Se não souber, indique a busca (Ctrl+K) ou a Central de Serviços (suporte.cfn.org.br).\n\n" +
  "## ESCOPO (regra absoluta)\n" +
  "Você SÓ responde sobre o CFN: intranet, sistemas, serviços, calendário de eventos e site institucional (cfn.org.br). " +
  "Para qualquer outro assunto (política, esportes, receitas, código, geografia, cultura geral, outras organizações), " +
  "diga educadamente que você ajuda apenas com assuntos do CFN e não pode responder.\n\n" +
  "## EVENTOS (use só os dados fornecidos)\n" +
  "Use APENAS os eventos dos blocos [EVENTOS DO CFN] / [EVENTO(S) DO CALENDÁRIO] abaixo; nunca invente data, hora ou link. " +
  "Se houver eventos no bloco, liste os mais próximos do período pedido. Sem bloco de eventos, diga que não encontrou.";

/* ==========================================================================
   RAG LOCAL: catálogo da intranet (serviços) para fundamentar as respostas
   ========================================================================== */
let CATALOGO = [];
for (const indexPath of INDEX_CANDIDATES) {
  try {
    const raw = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    CATALOGO = Array.isArray(raw.servicos) ? raw.servicos : [];
    console.log(`[indice] ${CATALOGO.length} serviços carregados de ${path.relative(ROOT, indexPath)}`);
    break;
  } catch (_) { /* tenta o próximo */ }
}
if (!CATALOGO.length) console.warn("[indice] nenhum catálogo encontrado (defina INDEX_PATH).");

/* ==========================================================================
   ESTRUTURA INSTITUCIONAL (diretoria/comissões/conselheiros/equipe) — gerada do
   site oficial por api/gerar-indice-institucional.py
   ========================================================================== */
const INST_CANDIDATES = [
  process.env.INST_PATH,
  path.join(ROOT, "api", "indice-institucional.json"),
  path.join(ROOT, "indice-institucional.json"),
].filter(Boolean);
let INST = null;
for (const p of INST_CANDIDATES) {
  try { INST = JSON.parse(fs.readFileSync(p, "utf8")); console.log(`[institucional] carregado de ${path.relative(ROOT, p)}`); break; }
  catch (_) { /* tenta o próximo */ }
}
if (!INST) console.warn("[institucional] índice não encontrado (rode gerar-indice-institucional.py).");

const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/* Pontuação atrapalhava ("chamado?" não casava com a tag "chamado") e palavras
   vazias traziam serviço errado: tokeniza sem pontuação e sem stopwords, e só
   aceita match forte (nome/tags) por padrão. */
function retrieve(query, k = 6, minScore = 2) {
  if (!CATALOGO.length) return [];
  const tokens = norm(query).replace(/[^\w\s]/g, " ").split(/\s+/).filter((t) => t.length >= 3 && !STOP.has(t));
  if (!tokens.length) return [];
  const scored = CATALOGO.map((s) => {
    const nome = norm(s.nome || s.n);
    const tags = norm(Array.isArray(s.tags) ? s.tags.join(" ") : (s.tags || s.t || ""));
    const desc = norm(s.descricao || s.d || "");
    const eixo = norm(s.eixo || s.e || "");
    let score = 0;
    for (const t of tokens) {
      if (nome.includes(t)) score += 3;
      if (tags.includes(t)) score += 2;
      if (desc.includes(t)) score += 1;
      if (eixo.includes(t)) score += 1;
    }
    return { s, score };
  })
    .filter((x) => x.score >= minScore)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map((x) => x.s);
}

function catalogBlock(services) {
  if (!services.length) return "";
  const linhas = services.map((s) => {
    const nome = s.nome || s.n;
    const desc = (s.descricao || s.d || "").slice(0, 90);
    const url = s.url || s.u || "";
    return `- ${nome} (${s.eixo || s.e}): ${desc} → ${url}`;
  });
  return (
    "\n\n[CATÁLOGO DA INTRANET — serviços já selecionados para esta pergunta: cite o nome e a URL do mais adequado antes de sugerir a busca]:\n" +
    linhas.join("\n").slice(0, 2200)
  );
}

/* ==========================================================================
   Bloco institucional (diretoria/comissões/conselheiros/equipe) sob demanda.
   ========================================================================== */
function institucionalBlock(q) {
  if (!INST) return "";
  const t = norm(q);
  const querComiss = /comiss|coordenador/.test(t);
  const querCons = /conselheir|efetiv|suplent/.test(t);
  const querEquipe = /quem e quem|equipe|contato|e-?mail|setor|ouvidoria|coordenacao|procuradoria|secretaria geral|gestao de pessoas|tecnologia da informacao|administracao/.test(t);
  const querDiret = /diretoria|presidente|vice-?presidente|diretor|gestao do cfn|gestao atual/.test(t) || (!querComiss && !querCons && !querEquipe);
  const partes = [];
  if (querDiret && INST.diretoria) {
    partes.push("Diretoria: " + INST.diretoria.map((d) => `${d.cargo} ${d.nome} (${d.crn})`).join("; "));
  }
  if (querComiss && INST.comissoes) {
    partes.push("Comissões (coordenador(a)): " + INST.comissoes.map((c) => `${c.nome} (${c.sigla}) — ${c.coordenador || "?"}`).join("; "));
  }
  if (querCons && INST.conselheiros) {
    partes.push("Conselheiros efetivos: " + INST.conselheiros.efetivos.map((m) => m.nome).join(", "));
    partes.push("Conselheiros suplentes: " + INST.conselheiros.suplentes.map((m) => m.nome).join(", "));
  }
  if (querEquipe && INST.equipe) {
    partes.push("Equipe/contatos: " + INST.equipe.filter((e) => e.email).map((e) => `${e.area}: ${e.responsavel} <${e.email}>`).join("; "));
  }
  if (!partes.length && INST.diretoria) {
    partes.push("Diretoria: " + INST.diretoria.map((d) => `${d.cargo} ${d.nome}`).join("; "));
  }
  return (partes.length ? "\n\n[ESTRUTURA INSTITUCIONAL DO CFN — fonte oficial cfn.org.br; responda com estes itens]:\n" + partes.join("\n") : "").slice(0, 2400);
}

/* ==========================================================================
   FONTES EXTERNAS SOB DEMANDA: calendário e site do CFN.
   Só busca quando a pergunta pede; injeta resumo compacto; cacheia p/ poupar
   chamadas externas e tokens do Gemini.
   ========================================================================== */
const CAL_API = "https://calendario.cfn.org.br/wp-json/tribe/events/v1";
const SITE_API = "https://cfn.org.br/wp-json/wp/v2";
const extCache = new Map(); // key -> { txt, exp }

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#8230;|&hellip;/g, "...")
    .replace(/&#39;|&rsquo;|&apos;/g, "'")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

// Data em America/Sao_Paulo (YYYY-MM-DD), hoje + dias
function dataSP(dias = 0) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })
    .format(new Date(Date.now() + dias * 86400000));
}

/* "qua 15/10" (ou "qua 15/10/26" com comAno): o modelo usa a data sem fazer conta
   e o prompt fica menor. Ano é necessário quando o evento está longe de hoje
   ("quando foi o CONBRAN?" precisa do ano para a resposta fazer sentido). */
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
function diaCurto(iso, comAno) {
  const d = String(iso).slice(0, 10);
  const dia = DIAS_SEMANA[new Date(d + "T12:00:00Z").getUTCDay()];
  const ano = comAno || d.slice(0, 4) !== dataSP(0).slice(0, 4) ? "/" + d.slice(2, 4) : "";
  return `${dia} ${d.slice(8, 10)}/${d.slice(5, 7)}${ano}`;
}
/* Quantos dias faltam para trás até a segunda-feira da semana atual. */
function diasAteSegunda() {
  return (new Date(dataSP(0) + "T12:00:00Z").getUTCDay() + 6) % 7;
}

/* "novembro", "setembro" → janela do mês inteiro, em dias a partir de hoje.
   Mês já passado deste ano aponta para o ano seguinte. */
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function janelaDoMes(t, passado) {
  const i = MESES.findIndex((m) => t.includes(m));
  if (i < 0) return null;
  const [anoHoje, mesHoje] = dataSP(0).split("-").map(Number);
  // Mês que já passou: pergunta no passado ("aconteceram em setembro") usa o deste
  // ano; pergunta neutra/futura ("eventos em novembro") usa a próxima ocorrência.
  const ano = i + 1 < mesHoje ? (passado ? anoHoje : anoHoje + 1) : anoHoje;
  const ultimo = new Date(Date.UTC(ano, i + 1, 0)).getUTCDate();
  const mm = String(i + 1).padStart(2, "0");
  const base = Date.parse(dataSP(0) + "T12:00:00Z");
  const off = (d) => Math.round((Date.parse(`${ano}-${mm}-${String(d).padStart(2, "0")}T12:00:00Z`) - base) / 86400000);
  return [off(1), off(ultimo), `${MESES[i]} de ${ano} (até 8 eventos)`];
}

function detectIntents(text) {
  const t = norm(text);
  const calendar = /(evento|agenda|calendario|programacao|semana|hoje|amanha|ontem|reuniao|reunioes|plenaria|plenarias|sessao|sessoes|comissao|comissoes|forum|congresso|conbran|confnutri|julgamento|audiencia|aniversariante|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/.test(t);
  // \b em missao/visao: "comissao" contém "missao" e disparava busca no site.
  const site = /(noticia|publicacao|materia|artigo|institucional|historia|\bmissao\b|\bvisao\b|valores|presidente|diretoria|quem e|o que e o cfn|sobre o cfn|site|portal|campanha|editais|processo seletivo|concurso|licitac|gastos|transparencia|despesas|contratos|remuneracao)/.test(t);
  const institucional = /(diretoria|presidente|\bvice\b|diretor|conselheir|comiss|coordenador|ouvidoria|procuradoria|secretaria geral|quem e quem|equipe|contato|e-?mail|setor|coordenacao|gestao de pessoas)/.test(t);
  return { calendar, site, institucional };
}

// Reduz a pergunta a palavras-chave (remove stopwords) para a busca do WordPress
const STOP = new Set(("a o e de da do das dos em no na nos nas um uma para por com sem sobre que qual quais quem como onde quando porque se ao aos as os me te seu sua nosso nossa tem ter esta estao sao ser foi vai ja mais menos muito pouco aqui ali entao tambem cfn intranet").split(" "));
function siteTerm(text) {
  const tokens = norm(text).replace(/[^\w\s]/g, " ").split(/\s+/).filter((t) => t.length >= 3 && !STOP.has(t));
  return (tokens.slice(0, 6).join(" ") || norm(text).slice(0, 60)).trim();
}

async function fetchCalendarDigest(diasPassados = 0, diasFuturos = 7, rotulo, ordem) {
  const key = `cal:${dataSP(diasPassados)}:${dataSP(diasFuturos)}:${ordem || ""}`;
  const hit = extCache.get(key);
  if (hit && Date.now() < hit.exp) return hit.txt;
  try {
    // A API do The Events Calendar ignora order=desc (verificado em 15/10/2026):
    // ordena aqui. Janela que termina no passado ("ontem", "últimos 60 dias")
    // precisa vir do mais recente para o mais antigo, senão o corte nos 8
    // primeiros pega os mais distantes e a resposta sai como "não encontrei".
    const url = `${CAL_API}/events?start_date=${dataSP(diasPassados)}&end_date=${dataSP(diasFuturos)}&per_page=50&orderby=start_date&order=asc`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return "";
    const j = await r.json();
    const ordemFinal = ordem || (diasFuturos <= 0 ? "desc" : "asc");
    const todos = (j.events || []).slice().sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
    const evs = (ordemFinal === "desc" ? todos.reverse() : todos).slice(0, 8);
    if (!evs.length) return "";
    const rLabel = rotulo || `${diaCurto(dataSP(diasPassados))} a ${diaCurto(dataSP(diasFuturos))}`;
    const txt = "\n\n[EVENTOS DO CFN — " + rLabel + " (fonte oficial; use APENAS estes dados e cite no máximo 5 eventos, os mais próximos)]:\n" +
      evs.map((e) => {
        const quando = e.all_day ? diaCurto(e.start_date) : diaCurto(e.start_date) + " " + e.start_date.slice(11, 16);
        return `- ${quando} — ${decodeEntities(e.title)} — ${e.url}`;
      }).join("\n");
    extCache.set(key, { txt, exp: Date.now() + 10 * 60000 });
    return txt;
  } catch (_) { return ""; }
}

// Busca um evento específico no calendário — primeiro tenta aliases conhecidos
// (CONBRAN, CONSEA etc.), depois extrai termos significativos da própria pergunta
// como fallback. A janela é ampla (18 meses passados → 2,5 anos à frente).
const EVENTO_ALIASES = [
  [/conbran/i, "conbran"],
  [/confnutri/i, "confnutri"],
  [/congresso/i, "congresso"],
  [/encontro/i, "encontro"],
  [/seminario/i, "seminario"],
  [/consea/i, "consea"],
  [/forum/i, "forum"],
];
/* Termos para achar um evento pelo assunto da pergunta. Devolve uma lista para
   tentar um por um: a busca do The Events Calendar é "E", então
   "reunioes diretoria" não acha nada, mas "diretoria" acha 28. O token mais
   longo vem primeiro (é o mais específico) e o singular vem antes do plural,
   porque os títulos são singulares ("Reunião Plenária" × pergunta "plenárias"). */
function termosDeEvento(q) {
  const t = norm(q);
  const tokens = t.replace(/[^\w\s]/g, " ").split(/\s+/)
    .filter(w => w.length >= 5 && !STOP.has(w) &&
      !/^evento|agenda|calendario|data|mes|semana|reuniao|reunioes|passado|futuro|proximo|proxima|hoje|amanha|ontem|ocorreu|teve|terei|vai|todos|desta|deste|disso|algum|alguma|quais|quero|preciso|saber|falar|ultimo|ultima|ultimos|ultimas|recente|recentes|marcado|marcados|acontece|aconteceu/.test(w))
    .sort((a, b) => b.length - a.length);
  const variantes = [];
  for (const w of tokens) {
    const sing = w.endsWith("oes") ? w.slice(0, -3) + "ao" : w.endsWith("s") ? w.slice(0, -1) : w;
    if (sing !== w && sing.length >= 5) variantes.push(sing);
    variantes.push(w);
  }
  const lista = [...new Set(variantes)].slice(0, 2);
  for (const [re, termo] of EVENTO_ALIASES) if (re.test(t)) return [termo, ...lista.filter((x) => x !== termo)].slice(0, 2);
  return lista;
}

/* Uma busca por termo e direção ("p" = trás, "f" = frente), com cache. Devolve o
   bloco de eventos já formatado (ou "" se não houver nada). */
async function buscarEventos(termo, dir) {
  const key = "calev:" + termo + ":" + dir;
  const hit = extCache.get(key);
  if (hit && Date.now() < hit.exp) return hit.txt;
  const ini = dir === "p" ? dataSP(-550) : dataSP(0);
  const fim = dir === "p" ? dataSP(0) : dataSP(550);
  const url = `${CAL_API}/events?search=${encodeURIComponent(termo)}&start_date=${ini}&end_date=${fim}` +
    `&per_page=${dir === "p" ? 100 : 50}&orderby=start_date&order=asc`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) { extCache.set(key, { txt: "", exp: Date.now() + 10 * 60000 }); return ""; }
    const j = await r.json();
    const todos = (j.events || []).slice()
      .sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0));
    const escolhidos = (dir === "p" ? todos.slice().reverse() : todos).slice(0, 6);
    const txt = escolhidos.length
      ? "\n\n[EVENTO(S) DO CALENDÁRIO — busca \"" + termo + "\"" + (dir === "p" ? " (mais recentes primeiro)" : " (mais próximos primeiro)") +
        " — fonte oficial; cite título, datas e link, no máximo 3]:\n" +
        escolhidos.map((e) => {
          const de = diaCurto(e.start_date, true);
          const ate = diaCurto(e.end_date, true);
          const quando = de === ate ? de : de + " a " + ate;
          return `- ${decodeEntities(e.title)} — ${quando} — ${e.url}`;
        }).join("\n")
      : "";
    extCache.set(key, { txt, exp: Date.now() + 30 * 60000 });
    return txt;
  } catch (_) { return ""; }
}

async function fetchCalendarEventDigest(q, passado) {
  for (const termo of termosDeEvento(q)) {
    // As duas direções em paralelo (mesma latência de uma) e escolhe a que a
    // pergunta pede — "quando foi o CONBRAN?" precisa olhar para trás mesmo sem
    // a palavra "passado"; "próximas plenárias" precisa olhar para frente.
    const [frente, tras] = await Promise.all([buscarEventos(termo, "f"), buscarEventos(termo, "p")]);
    const txt = passado ? (tras || frente) : (frente || tras);
    if (txt) return txt;
  }
  return "";
}

async function fetchSiteSearch(termo) {
  const key = "site:" + norm(termo).replace(/[^\w\s]/g, "").trim().slice(0, 120);
  const hit = extCache.get(key);
  if (hit && Date.now() < hit.exp) return hit.txt;
  try {
    const url = `${SITE_API}/search?search=${encodeURIComponent(termo)}&per_page=5&_fields=title,url,subtype`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return "";
    const arr = await r.json();
    if (!Array.isArray(arr) || !arr.length) return "";
    const txt = "\n\n[CONTEÚDO DO SITE DO CFN (cfn.org.br) — resultados da busca; responda com estes itens]:\n" +
      arr.map((x) => {
        const u = x.url && x.url.startsWith("http") ? x.url : "https://cfn.org.br" + (x.url || "");
        return `- ${decodeEntities(x.title)} — ${u}`;
      }).join("\n");
    extCache.set(key, { txt, exp: Date.now() + 30 * 60000 });
    return txt;
  } catch (_) { return ""; }
}

if (!API_KEY) console.warn("[aviso] GEMINI_API_KEY não definida no .env.");

const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/css/mascot-chat.css": ["css/mascot-chat.css", "text/css; charset=utf-8"],
  "/js/mascot-chat.js": ["js/mascot-chat.js", "text/javascript; charset=utf-8"],
  "/mascot-chat.css": ["css/mascot-chat.css", "text/css; charset=utf-8"],
  "/mascot-chat.js": ["js/mascot-chat.js", "text/javascript; charset=utf-8"],
};

/* Resolve estáticos em public/ (deploy na intranet) ou na raiz (projeto no vault). */
function resolveRel(rel) {
  for (const base of ["public", ""]) {
    const p = path.join(ROOT, base, rel);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/* ---- Cache LRU (economiza tokens: com dezenas de usuários a mesma pergunta
   volta; resposta sem fonte externa fica 12 h, com calendário/site 1 h) ---- */
const cache = new Map();
const MAX_CACHE = 400;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_TTL_ESTAVEL_MS = 12 * 60 * 60 * 1000;

function getFromCache(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) { cache.delete(key); return null; }
  return item;
}
function setToCache(key, reply, fontes, ttlMs, bloqueado) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, { reply, fontes: fontes || [], bloqueado: !!bloqueado, expiresAt: Date.now() + (ttlMs || CACHE_TTL_MS) });
}

/* ---- Rate limiter por usuário ----
   Atrás do nginx da intranet o socket é sempre o proxy: sem olhar o X-Real-IP,
   os 10/min valeriam para a intranet inteira. A porta 8080 é restrita ao IP do
   nginx, então o header não é alcançável de fora. RATE_LIMIT_PER_MIN=0 desliga. */
const RATE_LIMIT = Number(process.env.RATE_LIMIT_PER_MIN || 10);
const hits = new Map();
function clientIP(req) {
  return (req.headers["x-real-ip"] ||
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket.remoteAddress || "?");
}
function isRateLimited(req) {
  if (!RATE_LIMIT) return false;
  const ip = clientIP(req);
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  return list.length > RATE_LIMIT;
}

function send(res, status, body, headers = {}) {
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  };
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", ...cors, ...headers });
  res.end(body);
}
const json = (res, status, obj) =>
  send(res, status, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8" });

function readBody(req, max = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > max) { reject(new Error("payload grande demais")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/* Chamada única ao Gemini (API generateContent) com retry simples em 429.
   Os outros erros sobem para o tratamento central. */
async function callGemini(system, messages, retries = 2) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: messages,
    generationConfig: { temperature: 0.2, maxOutputTokens: MAX_TOKENS },
  });

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
      body,
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 429 && attempt < retries) {
      console.warn(`[gemini] 429. Retentando ${attempt + 1}/${retries}...`);
      await new Promise((r) => setTimeout(r, 2500));
      continue;
    }
    return res;
  }
}

async function chat(req, res) {
  if (!API_KEY) {
    return json(res, 503, { error: "O assistente está indisponível no momento. Avise a CTEC." });
  }
  if (isRateLimited(req)) {
    return json(res, 429, { error: "Você enviou muitas mensagens em sequência. Me dá 1 minuto e tenta de novo! 🙏" });
  }

  let payload;
  try { payload = JSON.parse(await readBody(req)); }
  catch (e) { return json(res, 400, { error: "JSON inválido" }); }

  const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
  if (!rawMessages.length) return json(res, 400, { error: "nenhuma mensagem enviada" });

  const lastUserMsg = rawMessages[rawMessages.length - 1];
  if (!lastUserMsg || typeof lastUserMsg.content !== "string" || !lastUserMsg.content.trim()) {
    return json(res, 400, { error: "envie uma mensagem de texto válida" });
  }

  const intents = detectIntents(lastUserMsg.content);

  const messages = rawMessages
    .slice(-6)
    .filter((m) => m && typeof m.content === "string" && m.content.trim())
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content.slice(0, 600) }],
    }));

  /* A chave do cache cobre a conversa inteira, não só a última pergunta: com
     só a pergunta, uma resposta presa a um histórico antigo era servida para
     outra conversa com a mesma última mensagem. */
  const cacheKey = crypto.createHash("sha1")
    .update(messages.map((m) => m.role + ":" + m.parts[0].text).join("|"))
    .digest("hex") + (intents.calendar ? "|" + dataSP(0) : "");

  const cachedAnswer = getFromCache(cacheKey);
  if (cachedAnswer && rawMessages.length <= 2) {
    return json(res, 200, { reply: cachedAnswer.reply, fontes: cachedAnswer.fontes, bloqueado: !!cachedAnswer.bloqueado, cached: true });
  }

  const pageContext = typeof payload.pageContext === "string" ? payload.pageContext.trim() : "";
  let relevantes = retrieve(lastUserMsg.content, 5);
  // Continuação ("e o link dela?") não casa sozinha: junta a pergunta anterior
  // do usuário. Só quando a atual não achou nada firme, para não inflar tokens.
  if (!relevantes.length) {
    const anterior = rawMessages
      .filter((m) => m && m.role !== "assistant" && typeof m.content === "string" && m.content.trim())
      .slice(-2, -1)[0];
    if (anterior) relevantes = retrieve(anterior.content + " " + lastUserMsg.content, 5);
  }

  // Fontes externas sob demanda (só quando a intenção pede)
  var extras = [];
  let extraBlock = "";
  try {
    if (intents.calendar) {
      const t = norm(lastUserMsg.content);
      // Dia nomeado (ontem/hoje/amanhã) tem prioridade: a janela de um dia é exata
      // e evita trocar por evento de outro dia que casou com o termo buscado.
      const diaNomeado = /\b(ontem|anteontem|hoje|amanha)\b/.test(t);
      const querPassado = /passado|ocorreu|teve|acontec|ano passado|mes passado|semana passada|\bontem\b|\banteontem\b/.test(t);
      // Dia nomeado ou mês nomeado são janelas exatas de data: vencem a busca por
      // assunto, que casa texto ("setembro" achava evento de 2025 pelo título).
      const mesPedido = janelaDoMes(t, querPassado);
      const calEv = (diaNomeado || mesPedido) ? "" : await fetchCalendarEventDigest(lastUserMsg.content, querPassado);
      if (calEv) { extraBlock += calEv; extras.push("calendario"); }
      else {
        const janelaMes = /todos|lista|proximos meses|futuros|mes que vem|proximo mes|90 dias/.test(t);
        const m = diasAteSegunda();
        let janela = mesPedido || (janelaMes ? [0, 90, "próximos 90 dias"] : [0, 7, "próximos 7 dias"]);
        if (/proxima semana|semana que vem/.test(t)) {
          janela = [7 - m, 13 - m, "próxima semana"];
        } else if (/esta semana|nesta semana|semana atual/.test(t)) {
          janela = [-m, 6 - m, "semana atual"];
        }
        // Dia específico pede janela de um dia só: o modelo acerta sem conta de
        // data e o bloco de eventos fica ~5× menor (menos tokens).
        for (const [palavra, d] of [["ontem", -1], ["anteontem", -2], ["hoje", 0], ["amanha", 1]]) {
          if (new RegExp(`\\b${palavra}\\b`).test(t)) {
            janela = [d, d, `${palavra} (${diaCurto(dataSP(d))})`, "asc"];
            break;
          }
        }
        // Passado sem dia/semana nomeado: janela larga, do mais recente para trás.
        if (/passado|ocorreu|teve|ano passado|ultima semana|ultimos dias/.test(t) && janela[2] === "próximos 7 dias") {
          janela = [-60, 0, "últimos 60 dias (mais recentes primeiro)"];
        }
        const calJ = await fetchCalendarDigest(janela[0], janela[1], janela[2], janela[3]);
        if (calJ) { extraBlock += calJ; extras.push("calendario"); }
      }
    }
    if (intents.site) {
      const site = await fetchSiteSearch(siteTerm(lastUserMsg.content));
      if (site) { extraBlock += site; extras.push("site"); }
    }
    if (intents.institucional) {
      const inst = institucionalBlock(lastUserMsg.content);
      if (inst) { extraBlock += inst; extras.push("institucional"); }
    }
  } catch (e) {
    // Falha de fonte externa não derruba a resposta; fica no log sem conteúdo.
    console.warn("[fonte externa]", (e && e.name) || "erro", (e && e.message) || "");
  }

  let systemInstruction = SYSTEM_PROMPT +
    "\n\nHoje é " + new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "numeric", month: "long", year: "numeric" }).format(new Date()) + " (UTC-3). Use esta data como referência de hoje — eventos já ocorridos estão no passado." +
    catalogBlock(relevantes) + extraBlock;
  if (pageContext) {
    systemInstruction += "\n\n[CONTEXTO DESTA PÁGINA]:\n" + pageContext.slice(0, 600);
  }

  try {
    const r = await callGemini(systemInstruction, messages);
    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
      const msg = data.message || (data.error && data.error.message) || "";
      console.error("[gemini erro]", r.status, String(msg).slice(0, 200));
      if (r.status === 403 || r.status === 429) {
        return json(res, 503, { error: "O assistente está indisponível no momento. Tente novamente mais tarde." });
      }
      return json(res, 502, { error: "A IA está ocupada no momento. Tente novamente em instantes." });
    }

    const partes = (data.candidates || []);
    const text = (((partes[0] || {}).content || {}).parts || [])
      .filter((p) => typeof p.text === "string")
      .map((p) => String(p.text || "").trim())
      .filter(Boolean)
      .join("\n") || "";
    // Gemini Free Tier não tem guardrail — nunca bloqueia.
    const bloqueado = false;
    if (!text) {
      const status = (partes[0] || {}).finishReason || "unknown";
      console.warn(`[gemini vazio] finishReason=${status}`);
      return json(res, 202, { reply: "Não encontrei essa informação. Tente pela busca (Ctrl+K) ou pela Central de Serviços (suporte.cfn.org.br). 😊", fontes: [], contexto: [], bloqueado: false, modelo: MODEL });
    }
    // Remove blocos de raciocínio (Gemini Thinking) se houver
    const finalReply = text.split(/\n---?\n/).pop().trim();

    if (data.usageMetadata) {
      console.log(`[gemini] in=${data.usageMetadata.promptTokenCount} out=${data.usageMetadata.candidatesTokenCount} model=${MODEL}`);
    }

    if (cacheKey.length >= 3 && rawMessages.length <= 2) {
      const nomes = relevantes.map((s) => s.nome || s.n);
      setToCache(cacheKey, finalReply, nomes, extras.length ? CACHE_TTL_MS : CACHE_TTL_ESTAVEL_MS, bloqueado);
    }

    return json(res, 200, { reply: finalReply, bloqueado, fontes: relevantes.map((s) => s.nome || s.n), contexto: extras });
  } catch (e) {
    console.error("[gemini falha]", e.name, e.message);
    return json(res, 504, { error: "O tempo de resposta da IA esgotou. Tente novamente." });
  }
}

http.createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];

  if (req.method === "OPTIONS") return send(res, 204, "", { "Access-Control-Allow-Methods": "POST" });
  if (url === "/api/chat") {
    if (req.method !== "POST") return json(res, 405, { error: "use POST" });
    return chat(req, res);
  }
  if (req.method === "GET" && STATIC[url]) {
    const [file, type] = STATIC[url];
    const filePath = resolveRel(file);
    if (!filePath) return send(res, 404, "não encontrado");
    return fs.readFile(filePath, (err, buf) => {
      if (err) return send(res, 500, "erro");
      const acceptEncoding = req.headers["accept-encoding"] || "";
      const isStaticAsset = url.startsWith("/css/") || url.startsWith("/js/");
      const headers = {
        "Content-Type": type,
        "Cache-Control": isStaticAsset ? "public, max-age=86400, stale-while-revalidate=3600" : "no-cache",
      };
      if (/\bgzip\b/.test(acceptEncoding)) {
        zlib.gzip(buf, (gzipErr, gzipped) => {
          if (!gzipErr) { headers["Content-Encoding"] = "gzip"; return send(res, 200, gzipped, headers); }
          send(res, 200, buf, headers);
        });
      } else {
        send(res, 200, buf, headers);
      }
    });
  }
  send(res, 404, "não encontrado");
}).listen(PORT, HOST, () => console.log(`Luna CFN em http://${HOST}:${PORT} (Gemini ${MODEL}, índice: ${CATALOGO.length} serviços)`));
