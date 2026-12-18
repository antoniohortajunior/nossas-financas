const APP_VERSION = "104";
const GRUPO_TODOS = "todos";
const GRUPO_DESPESAS = "despesas";
const GRUPO_ALASCA = "alasca";
/** Primeira linha de lançamentos nas abas Despesas / Alasca / Gastos Viagem (cabeçalho na linha 4). */
const DESP_DATA_START = 5;
const VIAGENS_SHEET = "Viagens";
const GASTOS_VIAGEM_SHEET = "Gastos Viagem";
const PAINEL_PERIOD_KEY = "financas-painel-period-v1";
const INSTALL_HINT_KEY = "financas-install-hint-v11";
const KEY = "minhas-financas-config";
const SCOPE =
  "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.profile";
/** Planilha padrão se planilha.json não existir ou estiver offline. */
const DEFAULTS = {
  spreadsheetUrl: "https://docs.google.com/spreadsheets/d/1jSJaWTpsmrjskUPhQS1fvQxVbs7dpI05NMzT7-IkS-o/edit",
  clientId: "1012119713797-8tig992brdgokg5uovs3oendceb9e5oj.apps.googleusercontent.com",
};
/** Reserva quando planilha.json não traz revisão. */
const PLANILHA_REV_FALLBACK = 1;
const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const state = {
  tab: "painel",
  clientId: "",
  spreadsheetId: "",
  token: null,
  loading: false,
  error: "",
  nome: "",
  mes: "",
  ano: new Date().getFullYear(),
  mesNum: new Date().getMonth() + 1,
  mesStart: "",
  mesEnd: "",
  despesas: [],
  alaskaDespesas: [],
  viagens: [],
  gastosViagem: [],
  receitas: [],
  categorias: [],
  painelDe: "",
  painelAte: "",
  /** Filtro unificado Painel + lista Despesas: todos | despesas | alasca | viagem:Nome */
  grupoFiltro: GRUPO_DESPESAS,
  searchHitKind: null,
  orcamento: [],
  listas: { categorias: [], tipos: [], prioridades: [], pagamentos: [], contas: [] },
  query: "",
  searchHitRow: null,
  filtro: "todas",
  catFilter: "",
  despSort: "vencimento",
  sheetOpen: false,
  sheetKind: "despesa",
  moreOpen: false,
  editingRow: null,
  toast: "",
  hint: "",
  booting: true,
  deleteConfirm: null,
  fluxoDias: [],
  ultimaConsolidacao: null,
  orcamentoOpen: false,
  categoriaSheetOpen: false,
  categoriaEditingRow: null,
  categoriaForm: { nome: "", limite: "", vinculo: "despesas" },
  viagemSheetOpen: false,
  viagemEditingRow: null,
  viagemCadastroForm: { nome: "", inicio: "", fim: "", previsto: "", ativa: true },
  viagemDeleteConfirm: null,
  despesasShowAll: false,
  somenteRecorrentes: false,
  recorrenteNextPrompt: null,
  form: blankForm(),
};

function blankForm(kind = "despesa") {
  if (kind === "receita") {
    return {
      pago: false,
      descricao: "",
      fonte: "Salário",
      vencimento: todayISO(),
      previsto: "",
      realizado: "",
      conta: "Nubank",
      observacoes: "",
      dataRecebimento: "",
    };
  }
  return {
    pago: false,
    descricao: "",
    categoria: "Moradia",
    tipo: "Variável",
    vencimento: todayISO(),
    prioridade: "Média",
    valor: "",
    dataPagamento: "",
    tipoPgto: "Crédito",
    conta: "Nubank",
    recorrente: "Não",
    parcela: "",
    observacoes: "",
    viagem: "",
    alocacaoGrupo: GRUPO_DESPESAS,
  };
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nowDateTimeBR() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function loadConfig() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

function saveConfig(partial) {
  const next = { ...loadConfig(), ...partial };
  localStorage.setItem(KEY, JSON.stringify(next));
}

function extractSpreadsheetId(input) {
  const text = String(input || "").trim();
  const m = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) return text;
  return "";
}

function normalizeClientId(input) {
  return String(input || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

function brl(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Valores curtos para a grade Mês (sem R$; k/M acima de 10 mil). */
function brlShort(n) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (abs >= 1_000_000) {
    const x = abs / 1_000_000;
    const s = x >= 10 ? String(Math.round(x)) : x.toFixed(1).replace(".", ",");
    return `${sign}${s}M`;
  }
  if (abs >= 10_000) {
    const x = abs / 1000;
    const s = x >= 100 ? String(Math.round(x)) : x.toFixed(1).replace(".", ",");
    return `${sign}${s}k`;
  }
  const cents = abs < 1000 && abs % 1 !== 0;
  return (
    sign +
    abs.toLocaleString("pt-BR", {
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    })
  );
}

function pct(n) {
  return `${Math.round((Number(n) || 0) * 10) / 10}%`.replace(".", ",");
}

const PT_MONTH = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

function serialToISO(v) {
  if (v == null || v === "") return "";
  if (typeof v === "string") {
    const br = v.trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?!\d)/);
    if (br) {
      let y = Number(br[3]);
      if (y < 100) y += 2000;
      return `${y}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    if (/^\d{5}(\.\d+)?$/.test(v.trim())) {
      const serial = Number(v);
      if (serial > 20000 && serial < 80000) return serialToISO(serial);
    }
    const mmy = v.toLowerCase().match(/([a-z]{3,9})[\s./\\-]+(?:de\s*)?(\d{4})/);
    if (!mmy) {
      const mmy2 = v.toLowerCase().match(/([a-z]{3,9})\.?\s*(?:de\s*)?(\d{4})/);
      if (mmy2) {
        const key = mmy2[1].slice(0, 3);
        const mon = PT_MONTH[key] || MONTHS.findIndex((m) => m.toLowerCase().startsWith(key)) + 1;
        if (mon > 0) return `${mmy2[2]}-${String(mon).padStart(2, "0")}-01`;
      }
    } else {
      const key = mmy[1].slice(0, 3);
      const mon = PT_MONTH[key] || MONTHS.findIndex((m) => m.toLowerCase().startsWith(key)) + 1;
      if (mon > 0) return `${mmy[2]}-${String(mon).padStart(2, "0")}-01`;
    }
    return v;
  }
  if (typeof v === "number") {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}

function cellYM(v) {
  const iso = serialToISO(v);
  if (/^\d{4}-\d{2}/.test(iso)) return iso.slice(0, 7);
  return "";
}

function isoToBR(iso) {
  if (!iso || iso.length < 10) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function isoToBRShort(iso) {
  if (!iso || iso.length < 10) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y.slice(-2)}`;
}

function ym(iso) {
  if (/^\d{4}-\d{2}/.test(iso || "")) return iso.slice(0, 7);
  return cellYM(iso);
}

function num(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  let s = String(v).replace("R$", "").replace(/\s/g, "").trim();
  if (!s) return 0;
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function fmtMoneyInput(v) {
  if (v == null || v === "") return "";
  const n = typeof v === "number" ? v : num(v);
  if (!Number.isFinite(n) || n === 0) return n === 0 ? "0,00" : "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function truthy(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v == null || v === "") return false;
  const s = String(v).trim().toUpperCase();
  if (s === "FALSE" || s === "FALSO" || s === "NÃO" || s === "NAO" || s === "NO") return false;
  return s === "TRUE" || s === "VERDADEIRO" || s === "SIM" || s === "PAGO" || s === "RECEBIDO" || s === "1" || s === "✓" || s === "☑";
}

function isRecorrenteSim(v) {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "sim" || s === "s" || s === "yes" || s === "true" || v === true;
}

/** Valor do lançamento: coluna Valor; legado Realizado/Previsto. */
function parseDespesaValorFromRow(r, idx) {
  const pick = (i) => (i != null && i >= 0 ? num(r[i]) : 0);
  if (idx?.valor != null) return pick(idx.valor);
  if (idx?.realizado != null) return pick(idx.realizado);
  if (idx?.previsto != null) return pick(idx.previsto);
  return pick(11) || pick(10);
}

/** Colunas onde gravar o valor (Valor + Realizado legado separado). */
function despesaValorWriteColumnIndices(idx) {
  const cols = new Set();
  const cValor = despColIdx(idx, "valor");
  if (cValor != null) cols.add(cValor);
  if (idx?.realizado != null) cols.add(idx.realizado);
  return [...cols];
}

function despValor(d) {
  if (!d) return 0;
  const v = num(d.valor);
  if (v) return v;
  return num(d.realizado) || num(d.previsto) || 0;
}

function formDespesaValor(f) {
  return num(f?.valor ?? f?.realizado ?? f?.previsto ?? 0);
}

function fmtDespesaValorInput(d) {
  return fmtMoneyInput(despValor(d));
}

/** Mesmo dia no mês seguinte (ex.: 31/01 → 28/02). */
function addMonthsSameDayISO(iso) {
  const base = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(base)) return "";
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(y, m - 1 + 1, d);
  const yy = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mo}-${da}`;
}

function normalizeExpenseKind(k) {
  const s = String(k ?? "").trim().toLowerCase();
  if (s === "alasca" || s === "alaska") return "alasca";
  if (s === "gastoviagem") return "gastoviagem";
  if (s === "receita") return "receita";
  return "despesa";
}

function grupoViagemKey(nome) {
  return `viagem:${String(nome || "").trim()}`;
}

function viagemNomeFromGrupo(grupo) {
  if (!String(grupo || "").startsWith("viagem:")) return "";
  return grupo.slice(7);
}

function isGrupoViagem(grupo) {
  return String(grupo || "").startsWith("viagem:");
}

function grupoAlocacaoToKind(grupo) {
  if (grupo === GRUPO_ALASCA) return "alasca";
  if (isGrupoViagem(grupo)) return "gastoviagem";
  return "despesa";
}

function kindToAlocacaoGrupo(kind, viagemNome = "") {
  if (kind === "alasca") return GRUPO_ALASCA;
  if (kind === "gastoviagem") {
    const v = String(viagemNome || "").trim();
    return v ? grupoViagemKey(v) : GRUPO_DESPESAS;
  }
  return GRUPO_DESPESAS;
}

function defaultAlocacaoFromFiltro() {
  const g = state.grupoFiltro;
  if (g === GRUPO_TODOS) return GRUPO_DESPESAS;
  return g;
}

function isViagemAtiva(v) {
  if (!v) return false;
  if (v.ativa === false) return false;
  const s = String(v.ativa ?? "sim").trim().toLowerCase();
  if (s === "não" || s === "nao" || s === "n" || s === "false" || s === "0" || s === "no") return false;
  return true;
}

function viagensAtivas() {
  return state.viagens.filter(isViagemAtiva);
}

function expenseGrupoLabel(kind, d) {
  if (kind === "alasca") return "Alasca";
  if (kind === "gastoviagem") return String(d?.viagem || "").trim() || "Viagem";
  return "Despesas";
}

function viagemRowToneIndex(viagemNome) {
  const nome = String(viagemNome || "").trim();
  if (!nome) return 0;
  const order = state.viagens.map((v) => String(v.nome || "").trim());
  const i = order.indexOf(nome);
  if (i >= 0) return i % 6;
  let h = 0;
  for (let c = 0; c < nome.length; c++) h = (h * 31 + nome.charCodeAt(c)) >>> 0;
  return h % 6;
}

const SVG_PGTO_PIX = `<svg class="pgto-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M11.2 2.2 8.5 4.9l2.7 2.7 2.7-2.7zm-5.4 5.4L3.1 10.3l2.7 2.7 2.7-2.7zm10.8 0-2.7 2.7 2.7 2.7 2.7-2.7zm-5.4 5.4-2.7 2.7 2.7 2.7 2.7-2.7zM6.5 18.1l-2.7 2.7 2.7 2.7 2.7-2.7zm10.8 0-2.7 2.7 2.7 2.7 2.7-2.7z"/></svg>`;

const SVG_PGTO_CREDITO = `<svg class="pgto-svg" viewBox="0 0 24 24" width="20" height="18" aria-hidden="true"><rect x="1.5" y="5" width="17" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="1.5" y1="9.5" x2="18.5" y2="9.5" stroke="currentColor" stroke-width="1.4"/><path d="M16.5 2.5 21 5 16.5 7.5Z" fill="currentColor"/></svg>`;

function expensePgtoIconHtml(tipoPgto) {
  const t = String(tipoPgto || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  if (!t) return "";
  if (t.includes("pix")) {
    return `<span class="pgto-ico pgto-pix" title="Pix">${SVG_PGTO_PIX}</span>`;
  }
  if (t.includes("credit") || t.includes("credito")) {
    return `<span class="pgto-ico pgto-credito" title="Cartão de crédito">${SVG_PGTO_CREDITO}</span>`;
  }
  return "";
}

/** Classe de fundo do card na lista unificada (por grupo). */
function expenseItemGrupoClass(kind, d) {
  if (kind === "alasca") return "item-grupo-alasca";
  if (kind === "gastoviagem") return `item-grupo-viagem item-grupo-viagem-${viagemRowToneIndex(d?.viagem)}`;
  return "item-grupo-despesa";
}

function grupoFiltroLabel(grupo = state.grupoFiltro) {
  if (grupo === GRUPO_TODOS) return "Todos";
  if (grupo === GRUPO_ALASCA) return "Alasca";
  if (grupo === GRUPO_DESPESAS) return "Despesas";
  if (isGrupoViagem(grupo)) return viagemNomeFromGrupo(grupo) || "Viagem";
  return "Despesas";
}

function matchesGrupoFiltro(kind, d, grupo = state.grupoFiltro) {
  if (grupo === GRUPO_TODOS) return true;
  if (grupo === GRUPO_DESPESAS) return kind === "despesa";
  if (grupo === GRUPO_ALASCA) return kind === "alasca";
  if (isGrupoViagem(grupo)) {
    const nome = viagemNomeFromGrupo(grupo);
    return kind === "gastoviagem" && String(d.viagem || "").trim() === nome;
  }
  return kind === "despesa";
}

function allExpenseEntries() {
  const out = [];
  for (const d of state.despesas) out.push({ d, kind: "despesa" });
  for (const d of state.alaskaDespesas) out.push({ d, kind: "alasca" });
  for (const d of state.gastosViagem) out.push({ d, kind: "gastoviagem" });
  return out;
}

function expenseInUnifiedListPeriod(d, kind) {
  if (state.despesasShowAll) return true;
  if (kind === "gastoviagem") return gastoDentroIntervaloViagem(d) || expenseInPainelPeriodForList(d);
  return expenseInPainelPeriodForList(d);
}

function filteredUnifiedExpenseEntries() {
  let list = allExpenseEntries().filter(({ d, kind }) => {
    if (!matchesGrupoFiltro(kind, d)) return false;
    return expenseInUnifiedListPeriod(d, kind);
  });
  if (state.catFilter) {
    const nk = normCat(state.catFilter);
    list = list.filter(({ d }) => normCat(d.categoria) === nk);
  }
  if (state.filtro === "pagar") list = list.filter(({ d }) => !despesaConsideradaPaga(d));
  if (state.filtro === "atrasadas") list = list.filter(({ d }) => String(d.status).toLowerCase().includes("atras"));
  if (state.somenteRecorrentes) list = list.filter(({ d }) => isRecorrenteSim(d.recorrente));
  const q = state.query.trim();
  if (q && !isValueQuery(q) && !parseQueryDate(q)) {
    const ql = q.toLowerCase();
    list = list.filter(
      ({ d, kind }) =>
        String(d.descricao).toLowerCase().includes(ql) ||
        String(d.categoria).toLowerCase().includes(ql) ||
        String(d.viagem || "").toLowerCase().includes(ql) ||
        expenseGrupoLabel(kind, d).toLowerCase().includes(ql)
    );
  }
  return list;
}

function sortedUnifiedExpenseEntries() {
  let list = filteredUnifiedExpenseEntries();
  const q = state.query.trim();
  if (q && (isValueQuery(q) || parseQueryDate(q))) {
    // sort applied below on d objects only
  }
  const sortMode = state.despSort || "vencimento";
  const byD = (a, b, cmp) => {
    const c = cmp(a.d, b.d);
    return c !== 0 ? c : a.d.sheetRow - b.d.sheetRow;
  };
  if (sortMode === "valor") {
    list.sort((a, b) => byD(a, b, (x, y) => despValor(x) - despValor(y)));
  } else if (sortMode === "pgto") {
    list.sort((a, b) => byD(a, b, (x, y) => compareDataValorDesc(despPgtoDate(x), despPgtoDate(y), x, y)));
  } else if (sortMode === "lancto") {
    list.sort((a, b) => byD(a, b, (x, y) => compareDataValorDesc(despDtLancamentoSortKey(x), despDtLancamentoSortKey(y), x, y)));
  } else if (sortMode === "descricao") {
    list.sort((a, b) =>
      byD(a, b, (x, y) =>
        String(x.descricao || "").localeCompare(String(y.descricao || ""), "pt-BR", { sensitivity: "base" })
      )
    );
  } else {
    list.sort((a, b) =>
      byD(a, b, (x, y) =>
        compareDataValorDesc(x.vencimento?.slice(0, 10) || "", y.vencimento?.slice(0, 10) || "", x, y)
      )
    );
  }
  return list;
}

function grupoFiltroSelectHtml(selectId, selected, opts = {}) {
  const { forAlocacao = false, extraTripNome = "" } = opts;
  let html = forAlocacao ? "" : `<option value="${GRUPO_TODOS}" ${selected === GRUPO_TODOS ? "selected" : ""}>Todos</option>`;
  html += `<option value="${GRUPO_DESPESAS}" ${selected === GRUPO_DESPESAS ? "selected" : ""}>Despesas</option>`;
  html += `<option value="${GRUPO_ALASCA}" ${selected === GRUPO_ALASCA ? "selected" : ""}>Alasca</option>`;
  const seen = new Set();
  for (const v of state.viagens) {
    if (!forAlocacao && !isViagemAtiva(v)) continue;
    if (forAlocacao && !isViagemAtiva(v)) continue;
    const key = grupoViagemKey(v.nome);
    if (seen.has(key)) continue;
    seen.add(key);
    html += `<option value="${esc(key)}" ${selected === key ? "selected" : ""}>${esc(v.nome)}</option>`;
  }
  if (forAlocacao && extraTripNome) {
    const key = grupoViagemKey(extraTripNome);
    if (!seen.has(key) && !isViagemAtiva(viagemByNome(extraTripNome))) {
      html += `<option value="${esc(key)}" ${selected === key ? "selected" : ""}>${esc(extraTripNome)} (inativa)</option>`;
    }
  }
  return `<select id="${selectId}" class="grupo-filtro-select">${html}</select>`;
}

function listaGrupoFiltroToolbarHtml() {
  return `
    <div class="lista-grupo-toolbar">
      <label class="grupo-filtro-field"><span>Grupo</span>${grupoFiltroSelectHtml("listaGrupoFiltro", state.grupoFiltro)}</label>
      ${somenteRecorrentesFilterHtml()}
    </div>`;
}

/** Aba da planilha ao gravar (alocação no formulário). */
function resolveExpenseKind(preferred) {
  const fromForm = state.form?.alocacaoGrupo;
  if (fromForm && state.sheetOpen && state.sheetKind !== "receita") {
    return grupoAlocacaoToKind(fromForm);
  }
  return normalizeExpenseKind(preferred ?? state.sheetKind);
}

function receitaRecebida(r) {
  return truthy(r.pago);
}

function isSheetFormulaError(v) {
  const s = String(v ?? "").trim();
  if (!s) return false;
  const low = s.toLowerCase();
  if (low.startsWith("#")) return true;
  return (
    low === "error" ||
    low.includes("#error") ||
    low.includes("#erro") ||
    low.includes("#n/a") ||
    low.includes("#valor") ||
    low.includes("#ref") ||
    low.includes("#name")
  );
}

function cleanSheetStatus(raw) {
  const s = String(raw ?? "").trim();
  return s && !isSheetFormulaError(s) ? s : "";
}

/** Status da receita no app (evita exibir #ERROR! quando a fórmula da planilha quebra). */
function receitaStatus(r) {
  const hasLinha =
    String(r.descricao || r.categoria || "").trim() ||
    num(r.previsto) ||
    num(r.realizado) ||
    despValor(r) > 0;
  if (!hasLinha) return "";
  if (receitaRecebida(r)) return "Recebido";
  const d = r.vencimento?.slice(0, 10) || "";
  if (!d) return "A receber";
  return d < todayISO() ? "Atrasado" : "A receber";
}

function receitaStatusLabel(r) {
  const fromSheet = cleanSheetStatus(r.status);
  if (fromSheet) return fromSheet;
  return receitaStatus(r) || (r.pago ? "Recebido" : "Pendente");
}

function despesaStatusLabel(d) {
  const fromSheet = cleanSheetStatus(d.status);
  if (fromSheet) return fromSheet;
  return despesaConsideradaPaga(d) ? "Pago" : "Pendente";
}

/** Igual à fórmula de Status da planilha: Pago? marcado ou data em Pagamento. Realizado preenchido sozinho não paga. */
function despesaConsideradaPaga(d) {
  if (!d) return false;
  if (truthy(d.pago)) return true;
  const st = String(cleanSheetStatus(d.status) || "").toLowerCase();
  if (st === "pago" || st === "paga" || st.startsWith("pago ") || st.startsWith("paga ")) return true;
  if (isoDatePrefix(d.dataPagamento)) return true;
  return false;
}

function despesaColNum(r, idx, field) {
  const i = idx?.[field];
  if (i == null || i < 0) return 0;
  return num(r[i]);
}

function valorReceitaRecebida(r) {
  if (!receitaRecebida(r)) return 0;
  return num(r.realizado) || 0;
}

function receitasRecebidasTotal() {
  return monthReceitas().reduce((a, x) => a + valorReceitaRecebida(x), 0);
}

function colLetter(i) {
  let n = i + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Notação A1 para a API (nome da aba entre aspas simples). */
function sheetRange(sheetTitle, a1) {
  const name = String(sheetTitle || "").replace(/'/g, "''");
  return `'${name}'!${a1}`;
}

function sheetKeyFromRange(rangeStr) {
  const part = String(rangeStr || "").split("!")[0] || "";
  return part.replace(/^'+|'+$/g, "").trim();
}

const DESP_COL = {
  pago: 0,
  competencia: 1,
  categoria: 2,
  descricao: 3,
  tipo: 4,
  vencimento: 5,
  dataPagamento: 6,
  prioridade: 7,
  status: 8,
  dias: 9,
  valor: 10,
  previsto: null,
  realizado: 10,
  pct: 11,
  diferenca: 12,
  situacao: 13,
  tipoPgto: 15,
  conta: 16,
  recorrente: 17,
  parcela: 18,
  observacoes: 19,
  dtLancamento: 20,
  viagem: 21,
};

const DATA_PAGAMENTO_HEADERS = new Set([
  "pagamento",
  "data pagamento",
  "data do pagamento",
  "data pago",
  "dt pagamento",
  "dt. pagamento",
]);

function isFormaPagamentoHeader(k) {
  return k.includes("forma") && k.includes("pag");
}

function isTipoPgtoHeader(k) {
  return (
    k === "tipo pgto" ||
    k === "tipo de pgto" ||
    k === "tipo pagamento" ||
    (k.includes("tipo") && k.includes("pgto"))
  );
}

function isDtLancamentoHeader(k) {
  return k.includes("dt") && (k.includes("lançamento") || k.includes("lancamento"));
}

function despColIdx(idx, field) {
  if (field === "dataPagamento") return DESP_COL.dataPagamento;
  if (field === "viagem") return idx?.viagem != null ? idx.viagem : DESP_COL.viagem;
  if (field === "valor") {
    if (idx?.valor != null) return idx.valor;
    return idx?.realizado ?? DESP_COL.realizado;
  }
  if (field === "previsto") return null;
  if (idx?.[field] != null) return idx[field];
  return DESP_COL[field] ?? null;
}

function defaultDespIdx() {
  const idx = { ...DESP_COL };
  idx.viagem = DESP_COL.viagem;
  return idx;
}

/** Índices da aba Gastos Viagem (mesma estrutura de Despesas + coluna Viagem). */
function gastosViagemParseIdx(despIdx) {
  const base = despIdx && Object.keys(despIdx).length ? despIdx : defaultDespIdx();
  const idx = { ...base };
  if (idx.valor == null && idx.realizado != null) idx.valor = idx.realizado;
  if (idx.viagem == null) {
    const legacy =
      idx.previsto === 10 && (idx.realizado === 11 || idx.valor === 11);
    idx.viagem = legacy ? 22 : DESP_COL.viagem;
  }
  return idx;
}

/** Leitura de Gastos Viagem com intervalo A5:W (usa cabeçalho já lido de Despesas). */
function parseGastosViagemFixed(values, despIdx) {
  const idx = gastosViagemParseIdx(despIdx);
  const rows = [];
  for (let i = 0; i < (values || []).length; i++) {
    const r = values[i] || [];
    if (!despesaRowHasData(r)) continue;
    const descricao = String(r[idx.descricao] ?? r[3] ?? "").trim();
    const temValor = parseDespesaValorFromRow(r, idx) > 0;
    if (!descricao && !temValor) continue;
    const compRaw = r[idx.competencia] ?? r[1] ?? "";
    rows.push({
      sheetRow: DESP_DATA_START + i,
      pago: truthy(r[idx.pago] ?? r[0]),
      competenciaRaw: compRaw,
      competencia: serialToISO(compRaw),
      categoria: String(r[idx.categoria] ?? r[2] ?? ""),
      descricao,
      tipo: String(r[idx.tipo] ?? r[4] ?? ""),
      vencimento: serialToISO(r[idx.vencimento] ?? r[5]),
      prioridade: String(r[idx.prioridade] ?? r[7] ?? ""),
      status: cleanSheetStatus(r[idx.status] ?? r[8]),
      valor: parseDespesaValorFromRow(r, idx),
      previsto: despesaColNum(r, idx, "previsto"),
      realizado: despesaColNum(r, idx, "realizado"),
      pct: num(r[idx.pct]),
      situacao: String(r[idx.situacao] ?? ""),
      dataPagamento: serialToISO(r[idx.dataPagamento] ?? r[6]),
      dataRecebimento: "",
      tipoPgto: String(r[idx.tipoPgto] ?? ""),
      dtLancamento: String(r[idx.dtLancamento] ?? ""),
      viagem: String(r[idx.viagem] ?? "").trim(),
      conta: String(r[idx.conta] ?? ""),
      recorrente: String(r[idx.recorrente] ?? "Não"),
      parcela: String(r[idx.parcela] ?? ""),
      observacoes: String(r[idx.observacoes] ?? r[20] ?? ""),
      classe: "",
      limite: 0,
      restante: 0,
      idx,
    });
  }
  return { headerRow: 3, idx, rows };
}

function parseViagensDataOnly(values) {
  const rows = [];
  for (let i = 0; i < (values || []).length; i++) {
    const r = values[i] || [];
    const nome = String(r[0] || "").trim();
    if (!nome) continue;
    const ativaRaw = r[5];
    const ativa =
      ativaRaw == null || String(ativaRaw).trim() === ""
        ? true
        : !["não", "nao", "n", "false", "0", "no"].includes(String(ativaRaw).trim().toLowerCase());
    rows.push({
      sheetRow: DESP_DATA_START + i,
      nome,
      inicio: serialToISO(r[1]),
      fim: serialToISO(r[2]),
      previsto: num(r[3]),
      realizado: num(r[4]),
      ativa,
    });
  }
  return { headerRow: 3, rows };
}

function mapHeaders(row) {
  const aliases = {
    pago: ["pago?", "pago", "recebido?", "recebido"],
    competencia: ["competência", "competencia"],
    categoria: ["categoria", "fonte"],
    fonte: ["fonte"],
    descricao: ["descrição", "descricao"],
    tipo: ["tipo"],
    vencimento: ["vencimento", "data prevista"],
    prioridade: ["prioridade"],
    status: ["status"],
    dias: ["dias"],
    previsto: ["previsto"],
    realizado: ["realizado"],
    valor: ["valor"],
    pct: ["%"],
    diferenca: ["diferença", "diferenca"],
    situacao: ["situação", "situacao"],
    dataRecebimento: ["recebimento", "data recebimento", "data do recebimento", "dt recebimento"],
    tipoPgto: ["tipo pgto", "tipo de pgto", "forma pagamento", "forma de pagamento", "meio pagamento", "forma"],
    dtLancamento: ["dt.lançamento", "dt.lancamento", "dt lançamento", "dt lancamento", "data lançamento", "data lancamento"],
    conta: ["conta"],
    recorrente: ["recorrente"],
    parcela: ["parcela"],
    observacoes: ["observações", "observacoes"],
    viagem: ["viagem"],
    classe: ["classe", "classe (50-30-20)", "classe 50-30-20"],
    limite: ["limite", "orçamento mensal", "orcamento mensal"],
    restante: ["restante"],
  };
  const idx = {};
  (row || []).forEach((h, i) => {
    const k = String(h || "").trim().toLowerCase();
    if (!k || k === "pagamentos" || isFormaPagamentoHeader(k)) return;
    if (isTipoPgtoHeader(k)) {
      idx.tipoPgto = i;
      return;
    }
    if (isDtLancamentoHeader(k)) {
      idx.dtLancamento = i;
      return;
    }
    if (DATA_PAGAMENTO_HEADERS.has(k)) {
      if (i === DESP_COL.dataPagamento) idx.dataPagamento = i;
      return;
    }
    for (const [field, names] of Object.entries(aliases)) {
      if (field === "tipoPgto" && !isTipoPgtoHeader(k) && k !== "forma" && !isFormaPagamentoHeader(k)) continue;
      if (names.includes(k) || (field === "classe" && k.includes("classe"))) idx[field] = i;
      else if (
        field === "limite" &&
        !k.includes("%") &&
        (k === "limite" || k.includes("orçamento mensal") || k.includes("orcamento mensal"))
      )
        idx[field] = i;
    }
  });
  idx.dataPagamento = DESP_COL.dataPagamento;
  if (idx.tipoPgto == null) idx.tipoPgto = DESP_COL.tipoPgto;
  if (idx.dtLancamento == null) idx.dtLancamento = DESP_COL.dtLancamento;
  if (idx.viagem == null) idx.viagem = DESP_COL.viagem;
  return idx;
}

function waitGoogle() {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const t = setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        clearInterval(t);
        resolve();
      } else if (Date.now() - t0 > 12000) {
        clearInterval(t);
        reject(new Error("Não foi possível carregar o login do Google."));
      }
    }, 40);
  });
}

let tokenClient = null;

async function api(path, options = {}) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${state.spreadsheetId}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${state.token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    await login(true);
    return api(path, options);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || `Erro ${res.status} na planilha`);
  }
  return data;
}

function login(silent) {
  return new Promise((resolve, reject) => {
    if (!tokenClient) {
      reject(new Error("Login do Google ainda não está pronto."));
      return;
    }
    tokenClient.callback = (resp) => {
      if (resp.error) {
        reject(new Error(resp.error_description || resp.error));
        return;
      }
      state.token = resp.access_token;
      resolve(resp);
    };
    tokenClient.requestAccessToken({ prompt: silent ? "" : "consent" });
  });
}

async function initTokenClient() {
  await waitGoogle();
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: state.clientId,
    scope: SCOPE,
    callback: () => {},
  });
}

async function ensureSession() {
  await initTokenClient();
  try {
    await login(true);
  } catch {
    await login(false);
  }
  await fetchGoogleProfile();
}

async function fetchGoogleProfile() {
  if (!state.token) return;
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${state.token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    const name = data.given_name || String(data.name || "").split(" ")[0] || "";
    if (name) {
      state.nome = name;
      saveConfig({ googleName: name });
    }
  } catch (_) {}
}

/**
 * Lê app/planilha.json no servidor. Se planilhaRev for maior que a salva no aparelho,
 * todos os usuários passam a usar o novo spreadsheetUrl na próxima abertura do app.
 */
async function syncPlanilhaFromPublisher() {
  let rev = PLANILHA_REV_FALLBACK;
  let url = DEFAULTS.spreadsheetUrl;
  let label = "";
  try {
    const res = await fetch(`./planilha.json?v=${APP_VERSION}`, { cache: "no-store" });
    if (res.ok) {
      const j = await res.json();
      if (j.spreadsheetUrl) url = String(j.spreadsheetUrl).trim();
      if (j.planilhaRev != null) rev = Number(j.planilhaRev) || rev;
      if (j.nome) label = String(j.nome).trim();
    }
  } catch (_) {}
  const cfg = loadConfig();
  if ((cfg.planilhaRev || 0) >= rev) {
    state.planilhaLabel = cfg.planilhaLabel || label;
    return;
  }
  const id = extractSpreadsheetId(url);
  if (!id) return;
  saveConfig({
    planilhaRev: rev,
    spreadsheetUrl: url,
    spreadsheetId: id,
    planilhaLabel: label,
  });
  state._planilhaMigrated = true;
  state.planilhaLabel = label;
}

function applyStoredConfig() {
  const cfg = loadConfig();
  state.clientId = normalizeClientId(cfg.clientId || DEFAULTS.clientId);
  state.spreadsheetId = cfg.spreadsheetId || extractSpreadsheetId(DEFAULTS.spreadsheetUrl);
  const spreadsheetUrl = cfg.spreadsheetUrl || DEFAULTS.spreadsheetUrl;
  state.planilhaLabel = cfg.planilhaLabel || state.planilhaLabel || "";
  saveConfig({
    clientId: state.clientId,
    spreadsheetId: state.spreadsheetId,
    spreadsheetUrl,
    planilhaRev: cfg.planilhaRev,
    planilhaLabel: state.planilhaLabel,
  });
  if (cfg.googleName) state.nome = cfg.googleName;
}

function planilhaRefHint() {
  const id = state.spreadsheetId || "";
  if (!id) return "";
  const tail = id.slice(-6);
  const name = state.planilhaLabel ? esc(state.planilhaLabel) : `···${esc(tail)}`;
  return `<p class="planilha-ref muted">Planilha: ${name}</p>`;
}

function pillClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("pago") || s.includes("recebido") || s.includes("orçamento") || s === "economia") return "p-ok";
  if (s.includes("breve") || s.includes("atenção")) return "p-warn";
  if (s.includes("atras") || s.includes("estour")) return "p-bad";
  return "p-wait";
}

function sameMonth(iso, vencimento) {
  const want = workMonthKey();
  const got = cellYM(iso) || ym(iso);
  if (got === want) return true;
  if (!got && vencimento) return cellYM(vencimento) === want;
  return false;
}

/** Intervalo do mês de trabalho (Config B9–B10 ou 1º/último dia de B5/B6). */
function workMonthBounds() {
  let start = state.mesStart?.slice(0, 10) || "";
  let end = state.mesEnd?.slice(0, 10) || "";
  if (start.length === 10 && end.length === 10) return { start, end };
  const y = Number(state.ano);
  const m = Number(state.mesNum);
  if (!y || !m || m < 1 || m > 12) return { start: "", end: "" };
  start = `${y}-${String(m).padStart(2, "0")}-01`;
  const ld = new Date(y, m, 0).getDate();
  end = `${y}-${String(m).padStart(2, "0")}-${String(ld).padStart(2, "0")}`;
  return { start, end };
}

function isoDatePrefix(v) {
  const iso = serialToISO(v);
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
  return "";
}

/**
 * Filtro por mês de trabalho (Config B5/B6) — fallback quando Painel sem datas.
 * Se há vencimento, só ele conta — nunca cai na competência repetida na planilha.
 */
function expenseInListMonth(d) {
  const want = workMonthKey();
  if (!want) return false;
  const vIso = isoDatePrefix(d.vencimento);
  if (vIso) return vIso.slice(0, 7) === want;
  if (String(d.vencimento ?? "").trim() !== "") return false;
  const cIso = isoDatePrefix(d.competencia);
  if (cIso) return cIso.slice(0, 7) === want;
  const rawYm = cellYM(d.competenciaRaw);
  if (rawYm) return rawYm === want;
  if (despesaConsideradaPaga(d)) {
    const pIso = isoDatePrefix(d.dataPagamento);
    if (pIso) return pIso.slice(0, 7) === want;
  }
  return false;
}

function expenseInWorkMonth(d) {
  return expenseInListMonth(d);
}

function inWorkMonth(d) {
  return expenseInListMonth(d);
}

function isSummaryRow(descricao) {
  const d = String(descricao || "").trim().toLowerCase();
  if (!d) return false;
  return d === "total" || d === "total geral" || d === "subtotal" || d.startsWith("total geral") || d.startsWith("subtotal");
}

function normCat(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeCatVinculo(v) {
  const s = normCat(v);
  return s === "alasca" ? "alasca" : "despesas";
}

function vinculoPlanilha(vinculo) {
  return normalizeCatVinculo(vinculo) === "alasca" ? "Alasca" : "Despesas";
}

function categoriasNomesForKind(kind) {
  const want = kind === "alasca" ? "alasca" : "despesas";
  const nomes = state.categorias
    .filter((c) => normalizeCatVinculo(c.vinculo) === want)
    .map((c) => c.categoria);
  if (nomes.length) return nomes;
  if (want === "despesas") return state.categorias.map((c) => c.categoria);
  return [];
}

function listasCatalogStart(listas) {
  for (let i = 0; i < listas.length; i++) {
    const row = listas[i] || [];
    const joined = row.map((x) => String(x || "").toLowerCase()).join("|");
    if (joined.includes("categoria") && (joined.includes("classe") || joined.includes("50-30") || joined.includes("503020"))) {
      return i + 1;
    }
  }
  return listas.length ? 1 : 0;
}

function parseListasCatalog(listas) {
  const classes = {};
  const limites = {};
  const start = listasCatalogStart(listas);
  for (let i = start; i < listas.length; i++) {
    const cat = String(listas[i][0] || "").trim();
    const cls = String(listas[i][1] || "").trim();
    if (!cat) continue;
    const nk = normCat(cat);
    if (nk === "categoria" || nk === "categorias") continue;
    const cl = cls.toLowerCase();
    if (cls && !cl.includes("classe") && !cl.includes("50-30")) {
      classes[cat] = cls;
      classes[nk] = cls;
    }
    if (listas[i][3] != null && String(listas[i][3]).trim() !== "") {
      const lim = num(listas[i][3]);
      limites[cat] = lim;
      limites[nk] = lim;
    }
  }
  return { classes, limites };
}

function lookupClasse(categoria) {
  const c = String(categoria || "").trim();
  if (!c) return "";
  const map = state.listas?.classesPorCategoria || {};
  return map[c] || map[normCat(c)] || "";
}

function classeMatches(classe, partial) {
  const c = normCat(classe);
  const p = normCat(partial);
  if (p.startsWith("poupan")) return c.includes("poupan") || c.includes("invest");
  if (p.startsWith("necess")) return c.includes("necess");
  if (p.startsWith("desej")) return c.includes("desej");
  return c.includes(p);
}

function orcamentoClasse(o) {
  return String(o?.classe || lookupClasse(o?.categoria) || "").trim();
}

function lookupLimite(categoria) {
  const c = String(categoria || "").trim();
  if (!c) return 0;
  const map = state.listas?.limitesPorCategoria || {};
  return num(map[c] ?? map[normCat(c)] ?? 0);
}

function hydrateOrcamentoMeta() {
  state.orcamento = state.orcamento.map((o) => ({
    ...o,
    classe: orcamentoClasse(o),
    limite: num(o.limite) || lookupLimite(o.categoria),
  }));
}

function parseViagensTable(values) {
  if (!values || !values.length) return { headerRow: 3, rows: [] };
  let headerRow = 0;
  for (let i = 0; i < Math.min(values.length, 12); i++) {
    const joined = (values[i] || []).map((x) => String(x || "")).join(" ").toLowerCase();
    if (joined.includes("viagem") && (joined.includes("início") || joined.includes("inicio"))) {
      headerRow = i;
      break;
    }
  }
  const rows = [];
  for (let i = headerRow + 1; i < values.length; i++) {
    const r = values[i] || [];
    const nome = String(r[0] || "").trim();
    if (!nome) continue;
    rows.push({
      sheetRow: i + 1,
      nome,
      inicio: serialToISO(r[1]),
      fim: serialToISO(r[2]),
      previsto: num(r[3]),
      realizado: num(r[4]),
    });
  }
  if (headerRow === 0) headerRow = 3;
  return { headerRow, rows };
}

function viagensNomes() {
  return state.viagens.map((v) => v.nome).filter(Boolean);
}

function parseTables(batch) {
  const byRange = {};
  (batch.valueRanges || []).forEach((vr) => {
    byRange[sheetKeyFromRange(vr.range)] = vr.values || [];
  });

  const cfg = byRange.Config || [];
  const cfgName = String(cfg[0]?.[0] || "").trim();
  const googleName = loadConfig().googleName || state.nome || "";
  state.nome =
    googleName ||
    (cfgName && cfgName.toLowerCase() !== "meu nome" ? cfgName : "Olá");
  state.ano = Number(cfg[1]?.[0] || new Date().getFullYear());
  state.mes = String(cfg[2]?.[0] || MONTHS[new Date().getMonth()]);
  const idxMes = MONTHS.findIndex((m) => m.toLowerCase() === state.mes.toLowerCase());
  state.mesNum = Number(String(cfg[3]?.[0] ?? "").replace(",", ".")) || (idxMes >= 0 ? idxMes + 1 : new Date().getMonth() + 1);
  state.mesStart = serialToISO(cfg[5]?.[0]);
  state.mesEnd = serialToISO(cfg[6]?.[0]);
  const listas = byRange.Listas || [];
  const pickCol = (c, from = 1) =>
    listas.slice(from).map((r) => r[c]).filter((v) => v != null && String(v).trim() !== "");

  function parseCategorias(values) {
    let headerRow = 0;
    for (let i = 0; i < Math.min(values.length, 8); i++) {
      const joined = (values[i] || []).map((x) => String(x || "")).join(" ").toLowerCase();
      if (joined.includes("categoria") && (joined.includes("orçamento") || joined.includes("orcamento"))) {
        headerRow = i;
        break;
      }
    }
    const rows = [];
    for (let i = headerRow + 1; i < values.length; i++) {
      const r = values[i] || [];
      const nome = String(r[0] || "").trim();
      if (!nome) continue;
      rows.push({
        sheetRow: i + 1,
        categoria: nome,
        limite: num(r[1]),
        previsto: num(r[2]),
        realizado: num(r[3]),
        pct: num(r[4]),
        situacao: String(r[5] || "").trim(),
        vinculo: normalizeCatVinculo(r[6]),
      });
    }
    return { headerRow, rows };
  }

  const catParsed = parseCategorias(byRange.Categorias || []);
  state._catMeta = { headerRow: catParsed.headerRow };
  state.categorias = catParsed.rows;
  const cats = catParsed.rows;
  const limitesPorCategoria = {};
  const nomesDesp = [];
  const nomesAla = [];
  for (const c of cats) {
    if (normalizeCatVinculo(c.vinculo) === "alasca") nomesAla.push(c.categoria);
    else nomesDesp.push(c.categoria);
    if (c.limite) limitesPorCategoria[c.categoria] = c.limite;
  }
  const nomes = nomesDesp.length ? nomesDesp : cats.map((c) => c.categoria);
  state.listas = {
    categorias: nomes.length ? nomes : pickCol(0),
    categoriasDespesas: nomesDesp,
    categoriasAlasca: nomesAla,
    classesPorCategoria: {},
    limitesPorCategoria,
    tipos: pickCol(0).length ? pickCol(0) : ["Fixo", "Variável", "Assinatura"],
    prioridades: pickCol(1).length ? pickCol(1) : ["Alta", "Média", "Baixa"],
    pagamentos: pickCol(2).length ? pickCol(2) : ["Pix", "Débito", "Crédito", "Dinheiro", "Carnê"],
    contas: pickCol(3).length ? pickCol(3) : ["Nubank", "Itaú", "Carteira"],
    fontes: [],
  };

  function parseSheet(values, kind) {
    let headerRow = 0;
    for (let i = 0; i < Math.min(values.length, 15); i++) {
      const a = String(values[i][0] || "");
      if (a.includes("PESQUISA")) continue;
      const joined = values[i].map((x) => String(x || "")).join(" ").toLowerCase();
      const hasPago = a.toLowerCase().includes("pago") || joined.includes("pago");
      const hasRecebido = a.toLowerCase().includes("recebido") || joined.includes("recebido");
      const hasDesc = joined.includes("descrição") || joined.includes("descricao");
      const hasComp = joined.includes("competência") || joined.includes("competencia");
      const hasPrev = joined.includes("previsto");
      const hasValorHdr = joined.includes("valor") || joined.includes("realizado");
      const hasFonte = joined.includes("fonte");
      if (
        kind === "orcamento" &&
        joined.includes("categoria") &&
        (joined.includes("limite") || joined.includes("classe") || joined.includes("realizado"))
      ) {
        headerRow = i;
        break;
      }
      if (kind === "receita" && (hasRecebido || hasComp) && (hasDesc || hasPrev || hasFonte)) {
        headerRow = i;
        break;
      }
      if (kind === "despesa" && hasPago && (hasDesc || hasComp || hasPrev || hasValorHdr)) {
        headerRow = i;
        break;
      }
    }
    if (kind === "despesa" && headerRow === 0) headerRow = 3;
    const idx = mapHeaders(values[headerRow] || []);
    const rows = [];
    for (let i = 0; i < values.length; i++) {
      if (i === headerRow) continue;
      if (i < headerRow && !despesaRowHasData(values[i])) continue;
      const r = values[i] || [];
      const marker = String(r[0] || "");
      const joined = r.map((x) => String(x || "")).join(" ");
      if (marker.includes("PESQUISA")) continue;
      const descricao = String(r[idx.descricao] ?? "");
      const fonte = kind === "receita" ? String(r[idx.fonte] ?? r[idx.categoria] ?? r[2] ?? "") : "";
      const categoria = kind === "receita" ? fonte : String(r[idx.categoria] ?? (kind === "orcamento" ? r[1] : "") ?? "");
      const valorLinha = kind === "despesa" ? parseDespesaValorFromRow(r, idx) : 0;
      if (kind !== "orcamento" && !descricao && !categoria && !fonte && !valorLinha) continue;
      if (kind === "orcamento" && !isOrcamentoDataRow(categoria)) continue;
      if (kind === "despesa" && isSummaryRow(descricao)) continue;
      const compRaw = idx.competencia != null ? r[idx.competencia] : "";
      rows.push({
        sheetRow: i + 1,
        pago: truthy(kind === "despesa" ? (r[idx.pago] ?? r[0]) : r[idx.pago]),
        competenciaRaw: compRaw,
        competencia: serialToISO(compRaw),
        categoria: categoria || fonte,
        descricao,
        tipo: String(r[idx.tipo] || ""),
        vencimento: serialToISO(kind === "despesa" ? (r[idx.vencimento] ?? r[5]) : r[idx.vencimento]),
        prioridade: String(r[idx.prioridade] || ""),
        status: cleanSheetStatus(r[idx.status]),
        valor: kind === "despesa" ? valorLinha : 0,
        previsto: kind === "despesa" ? despesaColNum(r, idx, "previsto") : num(r[idx.previsto]),
        realizado: kind === "despesa" ? despesaColNum(r, idx, "realizado") : num(r[idx.realizado]),
        pct: num(r[idx.pct]),
        situacao: String(r[idx.situacao] || ""),
        dataPagamento: serialToISO(kind === "despesa" ? (r[idx.dataPagamento] ?? r[6]) : r[idx.dataPagamento]),
        dataRecebimento: serialToISO(r[idx.dataRecebimento]),
        tipoPgto: String(r[idx.tipoPgto] ?? r[idx.formaPagamento] ?? ""),
        dtLancamento: String(r[idx.dtLancamento] ?? ""),
        viagem: String(r[idx.viagem] ?? "").trim(),
        conta: String(r[idx.conta] || ""),
        recorrente: String(r[idx.recorrente] || "Não"),
        parcela: String(r[idx.parcela] || ""),
        observacoes: String(r[idx.observacoes] || ""),
        classe: kind === "orcamento" ? String(r[idx.classe] ?? r[2] ?? "").trim() : String(r[idx.classe] || ""),
        limite: kind === "orcamento" ? num(r[3] ?? r[idx.limite]) : num(r[idx.limite]),
        restante: num(r[idx.restante]),
        idx,
      });
    }
    return { headerRow, idx, rows };
  }

  const d = parseSheet(byRange.Despesas || [], "despesa");
  const ak = parseSheet(byRange.Alasca || [], "despesa");
  const gvVals = byRange[GASTOS_VIAGEM_SHEET];
  const gv = parseGastosViagemFixed(gvVals || [], d.idx);
  const viVals = byRange[VIAGENS_SHEET];
  const vi = parseViagensDataOnly(viVals || []);
  state._despMeta = d;
  state._alaskaMeta = byRange.Alasca && byRange.Alasca.length ? ak : null;
  state._gastosViagemMeta =
    gvVals != null
      ? gv
      : {
          headerRow: d.headerRow,
          idx: { ...d.idx, viagem: d.idx?.viagem ?? DESP_COL.viagem },
          rows: [],
        };
  state._viagensMeta = viVals != null ? vi : vi;
  state._recMeta = null;
  state.despesas = d.rows;
  state.alaskaDespesas = ak.rows;
  state.gastosViagem = gv.rows;
  state.viagens = vi.rows;
  state._gastosViagemSheetValues = gvVals || [];
  state._despSheetValues = byRange.Despesas || [];
  state._alaskaSheetValues = byRange.Alasca || [];
  state.receitas = [];
  state.orcamento = state.categorias.map((c) => ({
    categoria: c.categoria,
    limite: c.limite,
    previsto: c.previsto,
    realizado: c.realizado,
    pct: c.pct,
    situacao: c.situacao,
    restante: Math.max((c.limite || 0) - (c.realizado || 0), 0),
  }));
  enrichOrcamentoFromDespesas();
  hydrateOrcamentoMeta();
}

function enrichOrcamentoFromDespesas() {
  const totals = {};
  state.despesas.forEach((d) => {
    if (!inWorkMonth(d)) return;
    const cat = d.categoria || "Outros";
    if (!totals[cat]) totals[cat] = { previsto: 0, realizado: 0 };
    totals[cat].previsto += despValor(d);
    totals[cat].realizado += despesaConsideradaPaga(d) ? despValor(d) : 0;
  });
  if (!Object.keys(totals).length) return;
  const seen = new Set(state.orcamento.map((o) => o.categoria));
  state.orcamento = state.orcamento.map((o) => {
    const t = totals[o.categoria];
    if (!t) return o;
    const limite = o.limite || 0;
    const uso = limite ? t.realizado / limite : 0;
    return {
      ...o,
      previsto: t.previsto,
      realizado: t.realizado,
      situacao: o.situacao || (uso > 1 ? "estourou" : uso >= 0.9 ? "atenção" : "no limite"),
    };
  });
  for (const [categoria, t] of Object.entries(totals)) {
    if (seen.has(categoria)) continue;
    state.orcamento.push({
      sheetRow: 0,
      categoria,
      classe: lookupClasse(categoria),
      limite: lookupLimite(categoria),
      previsto: t.previsto,
      realizado: t.realizado,
      situacao: "sem limite",
      idx: {},
    });
  }
}

async function batchGetRanges(ranges, render = "FORMATTED_VALUE") {
  const q = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
  return api(`/values:batchGet?${q}&valueRenderOption=${render}`);
}

/** Lê Fluxo coluna a coluna — evita deslocar C/D quando células vazias são omitidas pela API. */
async function loadFluxoSheet() {
  const ranges = [
    "Fluxo de caixa!A5:A35",
    "Fluxo de caixa!B5:B35",
    "Fluxo de caixa!C5:C35",
    "Fluxo de caixa!D5:D35",
    "Fluxo de caixa!E5:E35",
    "Fluxo de caixa!F5:F35",
  ];
  const data = await batchGetRanges(ranges);
  const cols = (data.valueRanges || []).map((vr) => vr.values || []);
  const maxLen = Math.max(0, ...cols.map((c) => c.length));
  const rows = [];
  for (let i = 0; i < maxLen; i++) {
    rows.push([
      cols[0][i]?.[0],
      cols[1][i]?.[0],
      cols[2][i]?.[0],
      cols[3][i]?.[0],
      cols[4][i]?.[0],
      cols[5][i]?.[0],
    ]);
  }
  parseFluxoSheet(rows);
}

async function refresh() {
  if (state._refreshInFlight) {
    state._refreshQueued = true;
    return;
  }
  state._refreshInFlight = true;
  state.loading = true;
  state.error = "";
  state.hint = "";
  render();
  const watchdog = setTimeout(() => {
    if (state._refreshInFlight) {
      state._refreshInFlight = false;
      state.loading = false;
      showToast("Atualização demorou. Verifique a internet e toque Atualizar de novo.");
      render();
    }
  }, 45000);
  try {
    const data = await batchGetRanges([
      "Config!B4:B14",
      "Despesas!A1:V1500",
      "Categorias!A1:G60",
      "Listas!G4:N20",
    ]);
    try {
      const alaska = await batchGetRanges([sheetRange("Alasca", "A1:V1500")]);
      data.valueRanges = data.valueRanges.concat(alaska.valueRanges);
    } catch (_) {}
    try {
      const viagemBatch = await batchGetRanges([
        sheetRange(VIAGENS_SHEET, `A${DESP_DATA_START}:F120`),
        sheetRange(GASTOS_VIAGEM_SHEET, `A${DESP_DATA_START}:W1500`),
      ]);
      data.valueRanges = data.valueRanges.concat(viagemBatch.valueRanges);
    } catch (e) {
      state.hint =
        "Não foi possível ler Viagens / Gastos Viagem. Confira se as abas existem (Finanças → Criar abas Viagens + Gastos Viagem).";
    }
    parseTables(data);
    syncPainelPeriodDefaults();
    state.fluxoDias = [];
    state.fluxoFromSheet = false;
    state.ultimaConsolidacao = null;
    const monthCount = monthDespesas().length;
    if (state.grupoFiltro === GRUPO_ALASCA && !state._alaskaMeta) {
      state.hint =
        "Crie a aba Alasca na planilha (Finanças → Configurar → Criar aba Alasca) ou importe o modelo novo.";
    } else if (!state.despesas.length) {
      state.hint = "Nenhuma linha na aba Despesas. A planilha precisa das abas Config, Despesas, Categorias e Listas.";
    } else if (!monthCount) {
      state.hint = `${state.despesas.length} linha(s) na planilha, ${monthCount} no mês ${state.mes}/${state.ano}. Confira Config (B5/B6) e Competência ou Vencimento.`;
    }
  } catch (err) {
    state.error = err.message || String(err);
    showToast(state.error);
  } finally {
    clearTimeout(watchdog);
    state._refreshInFlight = false;
    state.loading = false;
    render();
    if (state._refreshQueued) {
      state._refreshQueued = false;
      refresh();
    }
  }
}

function monthDespesas() {
  return state.despesas.filter(expenseInListMonth);
}

function monthAlaska() {
  return state.alaskaDespesas.filter(expenseInListMonth);
}

function viagemByNome(nome) {
  const n = String(nome || "").trim();
  if (!n) return null;
  return state.viagens.find((v) => String(v.nome || "").trim() === n) || null;
}

/** Gasto entra na lista se a data (vencimento em prioridade) cai no intervalo início/fim da viagem vinculada. */
function gastoDentroIntervaloViagem(d) {
  const trip = viagemByNome(d.viagem);
  if (!trip) return false;
  const ti = trip.inicio?.slice(0, 10);
  const tf = trip.fim?.slice(0, 10);
  if (!ti || !tf) return true;
  const inRange = (iso10) => iso10 && iso10 >= ti && iso10 <= tf;
  const vIso = isoDatePrefix(d.vencimento);
  if (vIso) return inRange(vIso);
  if (String(d.vencimento ?? "").trim() !== "") return false;
  const cIso = isoDatePrefix(d.competencia);
  if (cIso) return inRange(cIso);
  if (despesaConsideradaPaga(d)) {
    const pIso = isoDatePrefix(d.dataPagamento);
    if (pIso) return inRange(pIso);
  }
  return false;
}

function gastosViagemInListPeriod() {
  return state.gastosViagem.filter(gastoDentroIntervaloViagem);
}

function viagemTripOverlapsPainel(viagemNome) {
  const { start, end } = painelPeriodBounds();
  if (!start || !end || !viagemNome) return false;
  const trip = state.viagens.find((v) => String(v.nome || "").trim() === String(viagemNome).trim());
  if (!trip) return false;
  const ti = trip.inicio?.slice(0, 10);
  const tf = trip.fim?.slice(0, 10);
  if (ti && tf) return tf >= start && ti <= end;
  return false;
}

function gastoViagemInPainelPeriod(d) {
  if (expenseInPainelPeriod(d)) return true;
  return viagemTripOverlapsPainel(d.viagem);
}

function expenseRows(kind) {
  if (kind === "alasca") return state.alaskaDespesas;
  if (kind === "viagem") return state.gastosViagem;
  return state.despesas;
}

function sheetTitleForKind(kind) {
  if (kind === "alasca") return "Alasca";
  if (kind === "gastoviagem") return GASTOS_VIAGEM_SHEET;
  if (kind === "receita") return "Receitas";
  return "Despesas";
}

function loadPainelPeriodFromStore() {
  try {
    const raw = localStorage.getItem(PAINEL_PERIOD_KEY);
    if (!raw) return;
    const o = JSON.parse(raw);
    if (o.painelDe) state.painelDe = o.painelDe;
    if (o.painelAte) state.painelAte = o.painelAte;
    if (typeof o.somenteRecorrentes === "boolean") state.somenteRecorrentes = o.somenteRecorrentes;
  } catch (_) {}
}

function savePainelPeriodToStore() {
  localStorage.setItem(
    PAINEL_PERIOD_KEY,
    JSON.stringify({
      painelDe: state.painelDe,
      painelAte: state.painelAte,
      somenteRecorrentes: state.somenteRecorrentes,
    })
  );
}

function painelSomenteRecorrentesAtivo() {
  return state.somenteRecorrentes;
}

function despesasPainelDataset() {
  let ds = despesasInPainelPeriod(state.grupoFiltro);
  if (painelSomenteRecorrentesAtivo()) {
    ds = ds.filter((d) => isRecorrenteSim(d.recorrente));
  }
  return ds;
}

function somenteRecorrentesFilterHtml(opts = {}) {
  const short = !!opts.short;
  const lbl = short ? "Recorrentes" : "Somente recorrentes";
  return `
    <label class="recorrentes-filter check-toggle ${state.somenteRecorrentes ? "on" : ""}">
      <span>${lbl}</span>
      <input type="checkbox" id="chkSomenteRecorrentes" ${state.somenteRecorrentes ? "checked" : ""} />
    </label>`;
}

function syncPainelPeriodDefaults() {
  loadPainelPeriodFromStore();
  if (!state.painelDe && state.mesStart) state.painelDe = state.mesStart.slice(0, 10);
  if (!state.painelAte && state.mesEnd) state.painelAte = state.mesEnd.slice(0, 10);
}

function painelPeriodBounds() {
  const start = state.painelDe || state.mesStart?.slice(0, 10) || "";
  const end = state.painelAte || state.mesEnd?.slice(0, 10) || "";
  return { start, end };
}

/** Garante datas do Painel (salvas) antes de filtrar Despesas / Alasca. */
function syncPainelPeriodForListTabs() {
  loadPainelPeriodFromStore();
  if (!state.painelDe && state.mesStart) state.painelDe = state.mesStart.slice(0, 10);
  if (!state.painelAte && state.mesEnd) state.painelAte = state.mesEnd.slice(0, 10);
}

function expenseListForKind(kind) {
  if (kind === "alasca") return state.alaskaDespesas;
  if (kind === "gastoviagem") return state.gastosViagem;
  return state.despesas;
}

function sameRecurringLancamento(kind, form, row) {
  if (normCat(row.descricao) !== normCat(form.descricao)) return false;
  if (normCat(row.categoria) !== normCat(form.categoria)) return false;
  if (kind === "gastoviagem") {
    return String(row.viagem || "").trim() === String(form.viagem || "").trim();
  }
  return true;
}

/** Já existe lançamento igual (descrição/categoria/viagem) com o mesmo vencimento? */
function hasRecurringLancamentoOnDate(kind, form, vencIso, excludeRow = null) {
  const venc = String(vencIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) return false;
  return expenseListForKind(kind).some((d) => {
    if (excludeRow != null && d.sheetRow === excludeRow) return false;
    if (isoDatePrefix(d.vencimento) !== venc) return false;
    return sameRecurringLancamento(kind, form, d);
  });
}

function valoresDespesaIguais(va, vb) {
  const a = num(va);
  const b = num(vb);
  if (a <= 0 || b <= 0) return false;
  return Math.abs(a - b) < 0.01;
}

/** Outros lançamentos (todas as abas) com o mesmo valor; exclude: [{ kind, sheetRow }]. */
function findLancamentosMesmoValor(valor, exclude = []) {
  const skip = new Set(exclude.map((e) => `${e.kind}:${e.sheetRow}`));
  const out = [];
  for (const entry of allExpenseEntries()) {
    const id = `${entry.kind}:${entry.d.sheetRow}`;
    if (skip.has(id)) continue;
    if (valoresDespesaIguais(despValor(entry.d), valor)) out.push(entry);
  }
  return out;
}

function avisoMesmoValorDespesa(f, kind, excludeRows) {
  if (isRecorrenteSim(f.recorrente)) return "";
  const valor = formDespesaValor(f);
  if (valor <= 0) return "";
  const dupes = findLancamentosMesmoValor(valor, excludeRows);
  if (!dupes.length) return "";
  const lim = 3;
  const partes = dupes.slice(0, lim).map(({ d, kind: k }) => {
    const venc = d.vencimento ? isoToBRShort(d.vencimento) : "";
    const grp = expenseGrupoLabel(k, d);
    const tit = String(d.descricao || "").trim() || "(sem descrição)";
    return venc ? `${tit} · ${grp} · vence ${venc}` : `${tit} · ${grp}`;
  });
  let msg = ` Outro(s) com o mesmo valor (${brl(valor)}): ${partes.join("; ")}`;
  if (dupes.length > lim) msg += `; +${dupes.length - lim}…`;
  return msg;
}

/** Título do período: mês inteiro → "Novembro de 2026"; senão intervalo em dd/mm/aa. */
function painelPeriodTitleLabel() {
  const { start, end } = painelPeriodBounds();
  if (!start || !end) return `${state.mes} de ${state.ano}`;
  const ym = start.slice(0, 7);
  if (ym === end.slice(0, 7) && start.endsWith("-01")) {
    const y = Number(start.slice(0, 4));
    const m = Number(start.slice(5, 7));
    if (m >= 1 && m <= 12) {
      const last = new Date(y, m, 0).getDate();
      const endFull = `${ym}-${String(last).padStart(2, "0")}`;
      if (end === endFull) return `${MONTHS[m - 1]} de ${y}`;
    }
  }
  return `${isoToBRShort(start)} a ${isoToBRShort(end)}`;
}

function expenseInPainelPeriod(d) {
  const { start, end } = painelPeriodBounds();
  if (!start || !end) return inWorkMonth(d);
  const comp = isoDatePrefix(d.competencia);
  const venc = isoDatePrefix(d.vencimento);
  const pgto = isoDatePrefix(d.dataPagamento);
  if (venc && venc >= start && venc <= end) return true;
  if (pgto && pgto >= start && pgto <= end) return true;
  if (comp && comp >= start && comp <= end) return true;
  return false;
}

/** Lista Despesas: mesmo intervalo do Painel (Início/Fim), priorizando vencimento. */
function expenseInPainelPeriodForList(d) {
  const { start, end } = painelPeriodBounds();
  if (!start || !end) return expenseInListMonth(d);
  const inRange = (iso10) => iso10 && iso10 >= start && iso10 <= end;
  const vIso = isoDatePrefix(d.vencimento);
  if (vIso) return inRange(vIso);
  if (String(d.vencimento ?? "").trim() !== "") return false;
  const cIso = isoDatePrefix(d.competencia);
  if (cIso) return inRange(cIso);
  if (despesaConsideradaPaga(d)) {
    const pIso = isoDatePrefix(d.dataPagamento);
    if (pIso) return inRange(pIso);
  }
  const rawIso = isoDatePrefix(d.competenciaRaw);
  if (rawIso) return inRange(rawIso);
  return false;
}

function despesasInListPeriod() {
  return state.despesas.filter(expenseInPainelPeriodForList);
}

function alascaInListPeriod() {
  return state.alaskaDespesas.filter(expenseInPainelPeriodForList);
}

function despesasInPainelPeriod(grupo = state.grupoFiltro) {
  if (grupo === GRUPO_TODOS) {
    const out = [];
    out.push(...state.despesas.filter(expenseInPainelPeriod));
    out.push(...state.alaskaDespesas.filter(expenseInPainelPeriod));
    out.push(...state.gastosViagem.filter(gastoViagemInPainelPeriod));
    return out;
  }
  if (grupo === GRUPO_DESPESAS) return state.despesas.filter(expenseInPainelPeriod);
  if (grupo === GRUPO_ALASCA) return state.alaskaDespesas.filter(expenseInPainelPeriod);
  if (isGrupoViagem(grupo)) {
    const nome = viagemNomeFromGrupo(grupo);
    return state.gastosViagem.filter(
      (d) => gastoViagemInPainelPeriod(d) && String(d.viagem || "").trim() === nome
    );
  }
  return state.despesas.filter(expenseInPainelPeriod);
}

function monthReceitas() {
  return state.receitas.filter((d) => inWorkMonth(d));
}

function transactionMonthKey(d) {
  const comp = d.competencia?.slice(0, 10);
  const venc = d.vencimento?.slice(0, 10);
  if (comp && /^\d{4}-\d{2}-\d{2}$/.test(comp)) return comp.slice(0, 7);
  if (venc && /^\d{4}-\d{2}-\d{2}$/.test(venc)) return venc.slice(0, 7);
  const fromComp = ym(d.competencia) || cellYM(d.competenciaRaw);
  if (fromComp) return fromComp;
  return ym(d.vencimento) || "";
}

function workMonthKey() {
  return `${state.ano}-${String(state.mesNum).padStart(2, "0")}`;
}

function monthLabelShort(key) {
  const m = Number(String(key).slice(5, 7));
  const yy = String(key).slice(2, 4);
  if (!m || m < 1 || m > 12) return key;
  return `${String(m).padStart(2, "0")}/${yy}`;
}

function isOrcamentoDataRow(categoria) {
  const c = String(categoria || "").trim();
  if (!c) return false;
  const low = c.toLowerCase();
  if (low === "categoria" || low === "categorias") return false;
  if (c.toUpperCase() === "TOTAL") return false;
  return true;
}

function categoriaClasse(cat) {
  const fromListas = lookupClasse(cat);
  if (fromListas) return fromListas;
  const nk = normCat(cat);
  const o = state.orcamento.find((x) => normCat(x.categoria) === nk);
  return orcamentoClasse(o);
}

/** Igual ao Painel da planilha: soma Realizado do Orçamento por classe; fallback nas despesas pagas. */
function gastoPorClasse503020(partial) {
  let fromOrc = 0;
  for (const o of state.orcamento) {
    if (!isOrcamentoDataRow(o.categoria)) continue;
    const cls = orcamentoClasse(o);
    if (!classeMatches(cls, partial)) continue;
    fromOrc += num(o.realizado) || 0;
  }
  if (fromOrc > 0) return fromOrc;
  return monthDespesas()
    .filter((d) => despesaConsideradaPaga(d) && classeMatches(categoriaClasse(d.categoria), partial))
    .reduce((a, x) => a + despValor(x), 0);
}

function despesasPagasTotal(list) {
  return list.filter((d) => despesaConsideradaPaga(d)).reduce((a, x) => a + despValor(x), 0);
}

function metrics() {
  const ds = despesasPainelDataset();
  let previstoViagem = 0;
  if (isGrupoViagem(state.grupoFiltro)) {
    const nome = viagemNomeFromGrupo(state.grupoFiltro);
    const v = state.viagens.find((x) => x.nome === nome);
    if (v?.previsto) previstoViagem = v.previsto;
  }
  const totalPeriodo = ds.reduce((a, x) => a + despValor(x), 0);
  const valorPago = despesasPagasTotal(ds);
  const pagar = ds.filter((x) => !despesaConsideradaPaga(x)).reduce((a, x) => a + despValor(x), 0);
  const previsto = isGrupoViagem(state.grupoFiltro) ? previstoViagem || totalPeriodo : totalPeriodo;
  const realizado = valorPago;
  const atrasadas = ds.filter((x) => String(x.status).toLowerCase().includes("atras")).length;
  const breve = ds.filter((x) => String(x.status).toLowerCase().includes("breve")).length;
  const limite = state.categorias
    .filter((x) => {
      if (isGrupoViagem(state.grupoFiltro)) return false;
      if (state.grupoFiltro === GRUPO_TODOS) return true;
      return normalizeCatVinculo(x.vinculo) === (state.grupoFiltro === GRUPO_ALASCA ? "alasca" : "despesas");
    })
    .reduce((a, x) => a + (x.limite || 0), 0);
  let recorrentesPagas = 0;
  for (const d of ds) {
    if (!isRecorrenteSim(d.recorrente) || !despesaConsideradaPaga(d)) continue;
    recorrentesPagas += despValor(d);
  }
  let recorrentesFuturos = 0;
  if (painelSomenteRecorrentesAtivo()) {
    recorrentesFuturos = ds.filter((d) => !despesaConsideradaPaga(d)).reduce((a, d) => a + despValor(d), 0);
  } else {
    let recList = despesasInPainelPeriod(state.grupoFiltro);
    for (const d of recList) {
      if (!isRecorrenteSim(d.recorrente) || despesaConsideradaPaga(d)) continue;
      recorrentesFuturos += despValor(d);
    }
  }
  return {
    previsto,
    realizado,
    pagar,
    economia: pagar,
    totalPeriodo,
    valorPago,
    atrasadas,
    breve,
    uso: previsto ? realizado / previsto : 0,
    limite,
    usoLimite: limite ? realizado / limite : 0,
    recorrentesPagas,
    recorrentesFuturos,
    grupoFiltro: state.grupoFiltro,
  };
}

function filteredDespesasBase(kind = "despesa") {
  let list =
    kind === "alasca"
      ? state.despesasShowAll
        ? state.alaskaDespesas.slice()
        : alascaInListPeriod()
      : kind === "gastoviagem"
        ? state.despesasShowAll
          ? state.gastosViagem.slice()
          : gastosViagemInListPeriod()
        : state.despesasShowAll
          ? state.despesas.slice()
          : despesasInListPeriod();
  if (state.catFilter) {
    const nk = normCat(state.catFilter);
    list = list.filter((d) => normCat(d.categoria) === nk);
  }
  if (state.filtro === "pagar") list = list.filter((d) => !despesaConsideradaPaga(d));
  if (state.filtro === "atrasadas") list = list.filter((d) => String(d.status).toLowerCase().includes("atras"));
  if (state.somenteRecorrentes && (kind === "despesa" || kind === "alasca")) {
    list = list.filter((d) => isRecorrenteSim(d.recorrente));
  }
  return list;
}

function findSearchHitRow(list, q) {
  const t = String(q || "").trim();
  if (!t) return null;

  if (isValueQuery(t)) {
    const target = num(t);
    if (!target) return null;
    let best = null;
    let bestVal = Infinity;
    for (const d of list) {
      const v = despValor(d);
      if (v >= target && v < bestVal) {
        best = d;
        bestVal = v;
      }
    }
    return best?.sheetRow ?? null;
  }

  const qDate = parseQueryDate(t);
  if (qDate) {
    let best = null;
    let bestDate = null;
    for (const d of list) {
      const v = d.vencimento?.slice(0, 10) || "";
      if (v && v >= qDate && (!bestDate || v < bestDate)) {
        best = d;
        bestDate = v;
      }
    }
    return best?.sheetRow ?? null;
  }

  const ql = t.toLowerCase();
  let textBest = null;
  for (const d of list) {
    const desc = String(d.descricao || "").toLowerCase();
    const cat = String(d.categoria || "").toLowerCase();
    const vi = String(d.viagem || "").toLowerCase();
    if (!desc.includes(ql) && !cat.includes(ql) && !vi.includes(ql)) continue;
    if (!textBest) {
      textBest = d;
      continue;
    }
    const cmp = String(d.descricao || "").localeCompare(String(textBest.descricao || ""), "pt-BR", {
      sensitivity: "base",
    });
    if (cmp < 0) textBest = d;
  }
  return textBest?.sheetRow ?? null;
}

function findSearchHitEntry(entries, q) {
  const list = entries.map((x) => x.d);
  const row = findSearchHitRow(list, q);
  if (row == null) return null;
  const matches = entries.filter((x) => x.d.sheetRow === row);
  return matches[0] || null;
}

function updateSearchHit() {
  const q = state.query.trim();
  if (state.tab !== "despesas" || !q) {
    state.searchHitRow = null;
    state.searchHitKind = null;
    return;
  }
  const entries = filteredUnifiedExpenseEntries();
  const hit = findSearchHitEntry(entries, q);
  state.searchHitRow = hit?.d?.sheetRow ?? null;
  state.searchHitKind = hit?.kind ?? null;
}

function despPgtoDate(d) {
  if (!despesaConsideradaPaga(d)) return "";
  return d.dataPagamento?.slice(0, 10) || d.vencimento?.slice(0, 10) || "";
}

function recRecebDate(r) {
  if (!r.pago) return "";
  return r.dataRecebimento?.slice(0, 10) || r.vencimento?.slice(0, 10) || "";
}

function fluxoCellNum(v) {
  if (v == null || String(v).trim() === "") return null;
  return num(v);
}

function parseFluxoSheet(values) {
  state.fluxoDias = [];
  state.fluxoFromSheet = false;
  for (let i = 0; i < (values || []).length; i++) {
    const r = values[i] || [];
    const dia = serialToISO(r[0]);
    if (!dia) continue;
    const saldoFinal = fluxoCellNum(r[4]);
    state.fluxoDias.push({
      sheetRow: 5 + i,
      dia,
      saldoInicial: fluxoCellNum(r[1]),
      despesas: fluxoCellNum(r[2]),
      receitas: fluxoCellNum(r[3]),
      saldoFinal,
      consolidado: truthy(r[5]),
    });
  }
  state.fluxoDias.sort((a, b) => a.dia.localeCompare(b.dia));
  state.fluxoFromSheet = state.fluxoDias.some((x) => x.saldoFinal != null);
  state.ultimaConsolidacao = null;
  for (const row of state.fluxoDias) {
    if (!row.consolidado) break;
    state.ultimaConsolidacao = row.dia;
  }
}

function isDiaConsolidado(isoDate) {
  const u = state.ultimaConsolidacao;
  if (!u || !isoDate) return false;
  return isoDate.slice(0, 10) <= u.slice(0, 10);
}

function validateDataMovimento(isoDate, label = "pagamento/recebimento") {
  if (!isoDate) return `Informe a data de ${label}.`;
  if (isDiaConsolidado(isoDate)) {
    const ate = isoToBRShort(state.ultimaConsolidacao);
    return `Este dia já foi consolidado (até ${ate}). Não é possível alterar.`;
  }
  return null;
}

function despesaDataPagamento(fOrRow) {
  const pgto = fOrRow.dataPagamento?.slice(0, 10) || "";
  const venc = fOrRow.vencimento?.slice(0, 10) || "";
  return pgto || venc || "";
}

/** Ao marcar pago: mesma data em vencimento (F) e pagamento (G). */
function syncDespesaDatasPago(form) {
  if (!form?.pago) return;
  const pgto = form.dataPagamento?.slice(0, 10) || "";
  const venc = form.vencimento?.slice(0, 10) || "";
  const data = pgto || venc;
  if (!data) return;
  form.dataPagamento = data;
  form.vencimento = data;
}

function validatePagoRecebido(f, kind) {
  if (!f.pago) return null;
  if (kind === "receita") {
    const dt = f.dataRecebimento || f.vencimento;
    return validateDataMovimento(dt, "recebimento");
  }
  const dt = despesaDataPagamento(f);
  if (!dt) return "Informe o vencimento ou a data de pagamento.";
  return validateDataMovimento(dt, "pagamento");
}

/** Data da receita no fluxo — igual à planilha: Data prevista (col E). */
function fluxoRecDate(r) {
  if (!receitaRecebida(r)) return "";
  return r.vencimento?.slice(0, 10) || r.dataRecebimento?.slice(0, 10) || "";
}

function fluxoCaixaComputed() {
  const start = state.mesStart?.slice(0, 10);
  const end = state.mesEnd?.slice(0, 10);
  if (!start || !end) return [];
  const saldo0 = Number(state.saldoInicial) || 0;
  const days = [];
  let d = new Date(`${start}T12:00:00`);
  const endD = new Date(`${end}T12:00:00`);
  while (d <= endD) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    days.push(`${y}-${m}-${dd}`);
    d.setDate(d.getDate() + 1);
  }
  let prevFinal = saldo0;
  return days.map((day, i) => {
    const despesas = state.despesas
      .filter((x) => x.pago && despPgtoDate(x) === day)
      .reduce((a, x) => a + (num(x.realizado) || 0), 0);
    const receitas = state.receitas
      .filter((x) => receitaRecebida(x) && fluxoRecDate(x) === day)
      .reduce((a, x) => a + valorReceitaRecebida(x), 0);
    const saldoInicial = i === 0 ? saldo0 : prevFinal;
    const saldoFinal = saldoInicial - despesas + receitas;
    prevFinal = saldoFinal;
    return { dia: day, saldoInicial, despesas, receitas, saldoFinal };
  });
}

function fluxoRowByDia(isoDate) {
  const t = String(isoDate || "").slice(0, 10);
  return state.fluxoDias.find((x) => x.dia.slice(0, 10) === t);
}

/** Clica no dia: consolida até ele ou desfaz consolidação dele e dos anteriores (col F na planilha). */
async function toggleFluxoConsolidacao(isoDate) {
  if (!state.token || !state.spreadsheetId) {
    showToast("Conecte-se à planilha para consolidar.");
    return;
  }
  const target = String(isoDate || "").slice(0, 10);
  const hit = fluxoRowByDia(target);
  if (!hit) {
    showToast("Dia não encontrado na aba Fluxo de caixa.");
    return;
  }
  const desmarcar = !!hit.consolidado;
  const novoValor = desmarcar ? false : true;
  const data = [];
  for (const row of state.fluxoDias) {
    if (row.dia.slice(0, 10) > target) continue;
    if (row.consolidado === novoValor) continue;
    data.push({
      range: `Fluxo de caixa!F${row.sheetRow}`,
      values: [[novoValor]],
    });
  }
  if (!data.length) {
    showToast(desmarcar ? "Nada a desmarcar." : "Já consolidado até este dia.");
    return;
  }
  state.loading = true;
  render();
  try {
    await api("/values:batchUpdate?valueInputOption=USER_ENTERED", {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    });
    await loadFluxoSheet();
    showToast(
      desmarcar
        ? `Consolidação desfeita em ${isoToBRShort(target)} e dias anteriores.`
        : `Consolidado até ${isoToBRShort(target)} (inclui dias anteriores).`
    );
  } catch (err) {
    state.error = err.message;
    showToast(err.message);
  } finally {
    state.loading = false;
    render();
  }
}

function fluxoRows() {
  const today = todayISO();
  const computed = fluxoCaixaComputed();
  const compMap = Object.fromEntries(computed.map((r) => [r.dia, r]));

  if (state.fluxoFromSheet && state.fluxoDias.length) {
    return state.fluxoDias
      .filter((r) => r.dia <= today && r.saldoFinal != null)
      .map((r) => {
        const comp = compMap[r.dia];
        const despesas = num(r.despesas) || num(comp?.despesas) || 0;
        const receitas = num(r.receitas) || num(comp?.receitas) || 0;
        const saldoInicial = num(r.saldoInicial ?? comp?.saldoInicial ?? state.saldoInicial);
        const saldoFinal = num(r.saldoFinal ?? comp?.saldoFinal ?? saldoInicial - despesas + receitas);
        return { dia: r.dia, saldoInicial, despesas, receitas, saldoFinal };
      });
  }
  return computed.filter((r) => r.dia <= today);
}

function addDaysISO(iso, delta) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function iterDaysISO(from, to) {
  const out = [];
  if (!from || !to || from > to) return out;
  let cur = from.slice(0, 10);
  const end = to.slice(0, 10);
  while (cur <= end) {
    out.push(cur);
    cur = addDaysISO(cur, 1);
  }
  return out;
}

function lastDayOfMonthKey(key) {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  if (!y || !m) return "";
  const d = new Date(y, m, 0, 12, 0, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function firstDayOfMonthKey(key) {
  return `${key}-01`;
}

function calendarMonthKeyNow() {
  return todayISO().slice(0, 7);
}

/** Saldos diários pelo fluxo (data de pgto/recebimento); âncora = 1º dia do mês em Config (B12). */
function buildCashSaldoByDay() {
  const anchor = state.mesStart?.slice(0, 10);
  const anchorSaldo = Number(state.saldoInicial) || 0;
  const deltas = {};
  const touch = (day) => {
    if (!day || day.length < 10) return;
    if (!deltas[day]) deltas[day] = { receitas: 0, despesas: 0 };
  };

  state.despesas.forEach((d) => {
    if (!despesaConsideradaPaga(d)) return;
    const day = despPgtoDate(d);
    if (!day) return;
    touch(day);
    deltas[day].despesas += despValor(d);
  });
  state.receitas.forEach((r) => {
    if (!receitaRecebida(r)) return;
    const day = fluxoRecDate(r) || recRecebDate(r);
    if (!day) return;
    touch(day);
    deltas[day].receitas += valorReceitaRecebida(r);
  });

  const fluxoMap = Object.fromEntries(fluxoRows().map((r) => [r.dia.slice(0, 10), r]));
  const movDays = Object.keys(deltas).sort();
  const today = todayISO();

  if (!anchor) {
    return { saldoStart: {}, saldoEnd: {}, deltas, anchor: "", today };
  }

  let minD = anchor;
  let maxD = today;
  for (const day of movDays) {
    if (day < minD) minD = day;
    if (day > maxD) maxD = day;
  }
  minD = firstDayOfMonthKey(minD.slice(0, 7));
  const maxMonth = maxD.slice(0, 7);
  const monthEnd = lastDayOfMonthKey(maxMonth);
  if (monthEnd && monthEnd > maxD) maxD = monthEnd;

  const days = iterDaysISO(minD, maxD);
  const anchorIdx = days.indexOf(anchor);
  const saldoStart = {};
  const saldoEnd = {};

  if (anchorIdx < 0) {
    return { saldoStart, saldoEnd, deltas, anchor, today };
  }

  const applyDay = (day, startVal) => {
    const flux = fluxoMap[day];
    const mov = deltas[day] || { receitas: 0, despesas: 0 };
    if (flux && state.fluxoFromSheet && flux.saldoInicial != null && flux.saldoFinal != null) {
      saldoStart[day] = num(flux.saldoInicial);
      saldoEnd[day] = num(flux.saldoFinal);
      return;
    }
    saldoStart[day] = startVal;
    saldoEnd[day] = startVal + mov.receitas - mov.despesas;
  };

  applyDay(anchor, anchorSaldo);

  for (let i = anchorIdx + 1; i < days.length; i++) {
    const day = days[i];
    const prev = days[i - 1];
    const start = saldoEnd[prev] ?? saldoStart[prev] ?? 0;
    applyDay(day, start);
  }
  for (let i = anchorIdx - 1; i >= 0; i--) {
    const day = days[i];
    const next = days[i + 1];
    const startNext = saldoStart[next];
    if (startNext == null) continue;
    const mov = deltas[day] || { receitas: 0, despesas: 0 };
    saldoEnd[day] = startNext;
    saldoStart[day] = saldoEnd[day] - mov.receitas + mov.despesas;
  }

  return { saldoStart, saldoEnd, deltas, anchor, today };
}

/** Resumo mensal: movimentação por data de pgto/recebimento; saldos do 1º dia e fim do mês (ou até hoje no mês corrente). */
function mesSummaries() {
  const { saldoStart, saldoEnd, deltas, today } = buildCashSaldoByDay();
  const monthKeys = new Set();
  Object.keys(deltas).forEach((day) => monthKeys.add(day.slice(0, 7)));
  const anchorKey = state.mesStart?.slice(0, 7);
  if (anchorKey) monthKeys.add(anchorKey);

  const keys = [...monthKeys].filter((k) => /^\d{4}-\d{2}$/.test(k)).sort();
  const curMonth = calendarMonthKeyNow();

  const rows = keys.map((key) => {
    let receitas = 0;
    let despesas = 0;
    for (const [day, mov] of Object.entries(deltas)) {
      if (day.slice(0, 7) !== key) continue;
      receitas += mov.receitas;
      despesas += mov.despesas;
    }
    const day1 = firstDayOfMonthKey(key);
    const isCurrent = key === curMonth;
    const monthLast = lastDayOfMonthKey(key);
    const endDay = isCurrent ? (today < monthLast ? today : monthLast) : monthLast;

    let saldoInicial = saldoStart[day1];
    if (saldoInicial == null && saldoEnd[day1] != null) {
      const mov0 = deltas[day1] || { receitas: 0, despesas: 0 };
      saldoInicial = saldoEnd[day1] - mov0.receitas + mov0.despesas;
    }
    let saldoFinal = saldoEnd[endDay];
    if (saldoFinal == null && saldoInicial != null) {
      saldoFinal = saldoInicial + receitas - despesas;
    }

    return {
      key,
      label: monthLabelShort(key),
      receitas,
      despesas,
      saldoInicial: saldoInicial ?? null,
      saldoFinal: saldoFinal ?? null,
      isCurrent,
    };
  });

  return rows.slice().reverse();
}

const REC_LIST_MARK =
  '<span class="rec-list-mark" title="Recorrente" aria-hidden="true"></span>';

function despSubline(d, kind) {
  const showRecMark =
    (kind === "despesa" || kind === "alasca") && isRecorrenteSim(d.recorrente);
  const rec = showRecMark ? REC_LIST_MARK : "";
  const parts = [];
  if (d.vencimento) parts.push(`vence${rec} ${isoToBRShort(d.vencimento)}`);
  if (despesaConsideradaPaga(d)) {
    const pg = despPgtoDate(d);
    if (pg) parts.push(`pgto${rec} ${isoToBRShort(pg)}`);
  }
  if (!parts.length && d.tipo) parts.push(esc(d.tipo));
  const head = d.viagem ? `${esc(d.viagem)} · ${esc(d.categoria)}` : esc(d.categoria);
  return `${head}${parts.length ? " · " + parts.join(" · ") : ""}`;
}

function isValueQuery(q) {
  const t = String(q || "").trim();
  if (!t || !/\d/.test(t)) return false;
  return /^[\d.,\s]+$/.test(t);
}

function parseQueryDate(q) {
  const m = String(q || "")
    .trim()
    .match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  let y = Number(m[3]);
  if (m[3].length === 2) y = 2000 + y;
  return `${y}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
}

function compareDataValorDesc(va, vb, a, b) {
  if (!va && !vb) return despValor(b) - despValor(a);
  if (!va) return 1;
  if (!vb) return -1;
  const byDate = vb.localeCompare(va);
  if (byDate !== 0) return byDate;
  return despValor(b) - despValor(a);
}

function despDtLancamentoSortKey(d) {
  const raw = String(d.dtLancamento || "").trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 16).replace(" ", "T");
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return raw;
  const y = m[3];
  const mo = String(Number(m[2])).padStart(2, "0");
  const day = String(Number(m[1])).padStart(2, "0");
  const h = m[4] != null ? String(Number(m[4])).padStart(2, "0") : "00";
  const min = m[5] != null ? String(Number(m[5])).padStart(2, "0") : "00";
  return `${y}-${mo}-${day}T${h}:${min}`;
}

function formatDtLancamentoDisplay(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\d{1,2}\/\d{1,2}\/\d{4}(\s+\d{1,2}:\d{2})?/.test(s)) return s;
  const key = despDtLancamentoSortKey({ dtLancamento: s });
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return s;
  return `${Number(m[3])}/${Number(m[2])}/${m[1]} ${m[4]}:${m[5]}`;
}

/** Linha secundária do card na lista (sem data/hora de lançamento; rótulo de grupo). */
function despListSubline(d, kind, opts = {}) {
  let line = despSubline(d, kind);
  if (kind === "despesa" || kind === "alasca") {
    const lan = formatDtLancamentoDisplay(d.dtLancamento);
    if (lan && line.startsWith(lan + " · ")) line = line.slice(lan.length + 3);
    else if (lan && line === lan) line = esc(d.categoria || d.viagem || "");
    else line = line.replace(/^\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}\s*·\s*/, "");
  }
  if (opts.showGrupo) {
    const gl = expenseGrupoLabel(kind, d);
    line = `<span class="grupo-tag">${esc(gl)}</span> · ${line}`;
  }
  return line;
}

function sortedDespesas() {
  return sortedExpenseList("despesa");
}

function sortedAlaska() {
  return sortedExpenseList("alasca");
}

function sortedGastosViagem() {
  return sortedExpenseList("gastoviagem");
}

function sortedExpenseList(kind) {
  let list = filteredDespesasBase(kind);
  const q = state.query.trim();

  if (q && !isValueQuery(q) && !parseQueryDate(q)) {
    const ql = q.toLowerCase();
    list = list.filter(
      (d) =>
        String(d.descricao).toLowerCase().includes(ql) ||
        String(d.categoria).toLowerCase().includes(ql) ||
        String(d.viagem || "").toLowerCase().includes(ql)
    );
  }

  const sortMode = state.despSort || "vencimento";
  if (sortMode === "valor") {
    list.sort((a, b) => {
      const d = despValor(a) - despValor(b);
      return d !== 0 ? d : a.sheetRow - b.sheetRow;
    });
  } else if (sortMode === "pgto") {
    list.sort((a, b) => {
      const d = compareDataValorDesc(despPgtoDate(a), despPgtoDate(b), a, b);
      return d !== 0 ? d : a.sheetRow - b.sheetRow;
    });
  } else if (sortMode === "lancto") {
    list.sort((a, b) => {
      const d = compareDataValorDesc(despDtLancamentoSortKey(a), despDtLancamentoSortKey(b), a, b);
      return d !== 0 ? d : a.sheetRow - b.sheetRow;
    });
  } else if (sortMode === "descricao") {
    list.sort((a, b) => {
      const d = String(a.descricao || "").localeCompare(String(b.descricao || ""), "pt-BR", {
        sensitivity: "base",
      });
      return d !== 0 ? d : a.sheetRow - b.sheetRow;
    });
  } else {
    list.sort((a, b) => {
      const d = compareDataValorDesc(
        a.vencimento?.slice(0, 10) || "",
        b.vencimento?.slice(0, 10) || "",
        a,
        b
      );
      return d !== 0 ? d : a.sheetRow - b.sheetRow;
    });
  }
  return list;
}

function receitasMetrics() {
  const rs = monthReceitas();
  return {
    previsto: rs.reduce((a, x) => a + x.previsto, 0),
    realizado: receitasRecebidasTotal(),
    atrasadas: rs.filter((x) => receitaStatusLabel(x).toLowerCase().includes("atras")).length,
  };
}

function isAndroid() {
  return /Android/i.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true
  );
}

function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isIOS() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isFullscreenActive() {
  return !!(
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.msFullscreenElement
  );
}

function shouldShowFullscreenControl() {
  if (!isMobile() || isFullscreenActive()) return false;
  if (isIOS()) return !window.navigator.standalone;
  return !isStandalone();
}

function enterFullscreen() {
  const el = document.documentElement;
  const fn =
    el.requestFullscreen ||
    el.webkitRequestFullscreen ||
    el.webkitRequestFullScreen ||
    el.msRequestFullscreen;
  if (!fn) return Promise.reject(new Error("unsupported"));
  try {
    return Promise.resolve(fn.call(el, { navigationUI: "hide" }));
  } catch {
    return Promise.resolve(fn.call(el));
  }
}

function renderInstallHint() {
  if (localStorage.getItem(INSTALL_HINT_KEY) === "1") return "";
  if (!isMobile() || isStandalone()) return "";

  let msg =
    "Menu ⋮ → <strong>Instalar app</strong> (ou Adicionar à tela inicial) e abra pelo ícone <strong>Finanças</strong>. Se a barra do Chrome aparecer, use <strong>Tela cheia</strong> ou <strong>⛶</strong> no topo.";
  if (isIOS()) {
    msg =
      "No iPhone, abra no <strong>Safari</strong> → Compartilhar → <strong>Adicionar à Tela de Início</strong> (não use o Chrome).";
  }

  return `
    <div class="install-hint" id="install-hint">
      <p>${msg}</p>
      <div class="install-hint-actions">
        <button type="button" class="install-hint-full" id="btn-fullscreen">Tela cheia</button>
        <button type="button" class="install-hint-close" id="btn-dismiss-install">Entendi</button>
      </div>
    </div>`;
}

function renderFullscreenBarBtn() {
  if (!shouldShowFullscreenControl()) return "";
  return `<button type="button" class="conn-link" id="btn-fullscreen-bar" title="Tela cheia">⛶</button>`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function options(list, selected) {
  const items = list.length ? list : [selected].filter(Boolean);
  return items.map((v) => `<option ${v === selected ? "selected" : ""}>${esc(v)}</option>`).join("");
}

function loadingView() {
  return `
    <div class="app">
      <div class="setup">
        <div class="hello">Minhas Finanças</div>
        <h1>Carregando…</h1>
        <p class="muted">Conectando à planilha e atualizando os dados.</p>
      </div>
    </div>`;
}

function loginView() {
  return `
    <div class="app">
      <div class="setup">
        <div class="hello">Minhas Finanças</div>
        <h1>Entrar</h1>
        <p>Toque abaixo para abrir com sua conta Google. Na primeira vez, o Google pede permissão; depois entra direto.</p>
        <p class="error" id="setupErr">${esc(state.error)}</p>
        <button type="button" class="save" id="btnConnect" style="margin:18px 0 0;width:100%">Entrar com Google</button>
      </div>
    </div>`;
}

function setupView() {
  return loginView();
}

function bottomDock() {
  const hideDock =
    state.sheetOpen || state.viagemSheetOpen || state.categoriaSheetOpen || state.orcamentoOpen;
  return `
    <footer class="bottom-dock${hideDock ? " dock-hidden" : ""}" role="navigation" aria-label="Menu principal">
      <nav class="dock-main tabs-4">
        <button type="button" class="tab ${state.tab === "painel" ? "on" : ""}" data-tab="painel">
          <span class="dock-ico" aria-hidden="true">◈</span><span class="dock-lbl">Painel</span>
        </button>
        <button type="button" class="tab ${state.tab === "despesas" ? "on" : ""}" data-tab="despesas">
          <span class="dock-ico" aria-hidden="true">≡</span><span class="dock-lbl">Despesas</span>
        </button>
        <button type="button" class="tab ${state.tab === "categorias" ? "on" : ""}" data-tab="categorias">
          <span class="dock-ico" aria-hidden="true">▦</span><span class="dock-lbl">Categ.</span>
        </button>
        <button type="button" class="tab ${state.tab === "viagens" ? "on" : ""}" data-tab="viagens">
          <span class="dock-ico" aria-hidden="true">✈</span><span class="dock-lbl">Viagens</span>
        </button>
      </nav>
    </footer>`;
}

function firstEmptyCategoriaRow() {
  const start = (state._catMeta?.headerRow ?? 3) + 2;
  const used = new Set(state.categorias.map((c) => c.sheetRow));
  for (let r = start; r < start + 50; r++) {
    if (!used.has(r)) return r;
  }
  return start + state.categorias.length;
}

function openCategoriaEdit(sheetRow) {
  const c = state.categorias.find((x) => x.sheetRow === sheetRow);
  if (!c) return;
  state.categoriaEditingRow = sheetRow;
  state.categoriaForm = {
    nome: c.categoria,
    limite: fmtMoneyInput(c.limite),
    vinculo: normalizeCatVinculo(c.vinculo),
  };
  state.categoriaSheetOpen = true;
  render();
}

function openNewCategoria() {
  state.categoriaEditingRow = null;
  state.categoriaForm = { nome: "", limite: "", vinculo: "despesas" };
  state.categoriaSheetOpen = true;
  render();
}

function firstEmptyViagemRow() {
  const start = DESP_DATA_START;
  const used = new Set(state.viagens.map((v) => v.sheetRow));
  for (let r = start; r < start + 80; r++) {
    if (!used.has(r)) return r;
  }
  return start + state.viagens.length;
}

async function resolveNewViagemRow() {
  const start = DESP_DATA_START;
  const used = new Set(state.viagens.map((v) => v.sheetRow));
  try {
    const snap = await batchGetRanges([sheetRange(VIAGENS_SHEET, `A${start}:A${start + 79}`)]);
    const col = snap.valueRanges?.[0]?.values || [];
    for (let i = 0; i < col.length; i++) {
      const nome = String(col[i]?.[0] ?? "").trim();
      if (nome) used.add(start + i);
    }
  } catch (_) {}
  for (let r = start; r < start + 80; r++) {
    if (!used.has(r)) return r;
  }
  return start + used.size;
}

function openViagemEdit(sheetRow) {
  const v = state.viagens.find((x) => x.sheetRow === sheetRow);
  if (!v) return;
  state.viagemEditingRow = sheetRow;
  state.viagemDeleteConfirm = null;
  state.viagemCadastroForm = {
    nome: v.nome,
    inicio: v.inicio || "",
    fim: v.fim || "",
    previsto: fmtMoneyInput(v.previsto),
    ativa: isViagemAtiva(v),
  };
  state.viagemSheetOpen = true;
  render();
}

function openNewViagem() {
  state.viagemEditingRow = null;
  state.viagemCadastroForm = { nome: "", inicio: todayISO(), fim: todayISO(), previsto: "", ativa: true };
  state.viagemDeleteConfirm = null;
  state.viagemSheetOpen = true;
  render();
}

function openViagemDeleteConfirm() {
  if (!state.viagemEditingRow) return;
  const v = state.viagens.find((x) => x.sheetRow === state.viagemEditingRow);
  if (!v) return;
  state.viagemDeleteConfirm = { row: state.viagemEditingRow, nome: v.nome || "(sem nome)" };
  render();
}

function closeViagemDeleteConfirm() {
  state.viagemDeleteConfirm = null;
  render();
}

async function deleteViagemRow(row) {
  state.loading = true;
  state.viagemDeleteConfirm = null;
  state.viagemSheetOpen = false;
  state.viagemEditingRow = null;
  render();
  try {
    const sheetId = await getViagensSheetId();
    await api(":batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: "ROWS",
                startIndex: row - 1,
                endIndex: row,
              },
            },
          },
        ],
      }),
    });
    showToast("Viagem excluída. Os gastos em Gastos na viagem permanecem na planilha.");
    await refresh();
  } catch (err) {
    state.loading = false;
    showToast(err.message);
    render();
  }
}

async function saveViagemCadastro() {
  syncViagemFormFromDom();
  const nome = String(state.viagemCadastroForm.nome || "").trim();
  if (!nome) {
    showToast("Informe o nome da viagem.");
    return;
  }
  const row = state.viagemEditingRow || (await resolveNewViagemRow());
  state.loading = true;
  state.viagemSheetOpen = false;
  render();
  try {
    try {
      await getViagensSheetId();
    } catch {
      showToast('Crie a aba Viagens (Finanças → Criar abas Viagens + Gastos Viagem).');
      return;
    }
    const prev = num(state.viagemCadastroForm.previsto);
    await api("/values:batchUpdate?valueInputOption=USER_ENTERED", {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: [
          { range: sheetRange(VIAGENS_SHEET, `A${row}`), values: [[nome]] },
          { range: sheetRange(VIAGENS_SHEET, `B${row}`), values: [[isoToBR(state.viagemCadastroForm.inicio)]] },
          { range: sheetRange(VIAGENS_SHEET, `C${row}`), values: [[isoToBR(state.viagemCadastroForm.fim)]] },
          { range: sheetRange(VIAGENS_SHEET, `D${row}`), values: [[prev]] },
          {
            range: sheetRange(VIAGENS_SHEET, `F${row}`),
            values: [[state.viagemCadastroForm.ativa !== false ? "Sim" : "Não"]],
          },
        ],
      }),
    });
    showToast(state.viagemEditingRow ? "Viagem atualizada." : "Viagem cadastrada.");
    state.viagemEditingRow = null;
    await refresh();
  } catch (err) {
    state.error = err.message;
    showToast(err.message);
    render();
  } finally {
    state.loading = false;
    render();
  }
}

async function saveCategoriaSheet() {
  const nome = String(state.categoriaForm.nome || "").trim();
  if (!nome) {
    showToast("Informe o nome da categoria.");
    return;
  }
  const limite = num(state.categoriaForm.limite);
  const vinculo = vinculoPlanilha(state.categoriaForm.vinculo);
  const row = state.categoriaEditingRow || firstEmptyCategoriaRow();
  state.loading = true;
  state.categoriaSheetOpen = false;
  render();
  try {
    await api("/values:batchUpdate?valueInputOption=USER_ENTERED", {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: [
          { range: sheetRange("Categorias", `A${row}`), values: [[nome]] },
          { range: sheetRange("Categorias", `B${row}`), values: [[limite]] },
          { range: sheetRange("Categorias", `G${row}`), values: [[vinculo]] },
        ],
      }),
    });
    showToast(state.categoriaEditingRow ? "Categoria atualizada." : "Categoria criada.");
    state.categoriaEditingRow = null;
    await refresh();
  } catch (err) {
    state.error = err.message;
    showToast(err.message);
    render();
  } finally {
    state.loading = false;
    render();
  }
}

function categoriasView() {
  const rows = state.categorias
    .slice()
    .sort((a, b) => (b.realizado || 0) - (a.realizado || 0))
    .map(
      (c) => `
      <button type="button" class="cat-item" data-cat-row="${c.sheetRow}">
        <span>
          <b>${esc(c.categoria)}</b>
          <small>${normalizeCatVinculo(c.vinculo) === "alasca" ? "Alasca" : "Despesas"} · orçamento ${brl(c.limite)} · pago ${brl(c.realizado)}</small>
        </span>
        <span class="cat-amt">${esc(c.situacao || "—")}</span>
      </button>`
    )
    .join("");
  return `
    <div class="scroll">
      <div class="topbar">
        <div class="title" style="margin-top:0">Categorias</div>
        <div class="topbar-actions">
          <button type="button" class="linkish" data-refresh id="btnReloadCat">${state.loading ? "…" : "Atualizar"}</button>
        </div>
      </div>
      <p class="muted" style="font-size:12px;margin-top:6px">Toque para editar nome, orçamento e se a categoria é de Despesas ou Alasca.</p>
      <button type="button" class="save" id="btnNovaCategoria" style="margin-top:14px">Nova categoria</button>
      ${rows || `<div class="empty" style="margin-top:16px">Nenhuma categoria na aba Categorias.</div>`}
    </div>`;
}

function categoriaSheetView() {
  if (!state.categoriaSheetOpen) return "";
  const f = state.categoriaForm;
  return `
    <div class="sheet open" id="catSheet">
      <div class="sheet-head">
        <h2>${state.categoriaEditingRow ? "Editar categoria" : "Nova categoria"}</h2>
        <div class="sheet-head-actions">
          <button type="button" class="ghost" id="closeCatSheet" aria-label="Fechar">×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="field"><label>Nome</label><input id="fCatNome" value="${esc(f.nome)}" autocomplete="off" /></div>
        <div class="field"><label>Orçamento mensal (R$)</label><input id="fCatLimite" inputmode="decimal" value="${esc(f.limite)}" /></div>
        <div class="field"><label>Vinculado a</label><select id="fCatVinculo">
          <option value="despesas" ${normalizeCatVinculo(f.vinculo) === "despesas" ? "selected" : ""}>Despesas</option>
          <option value="alasca" ${normalizeCatVinculo(f.vinculo) === "alasca" ? "selected" : ""}>Alasca</option>
        </select></div>
      </div>
      <button type="button" class="save" id="saveCatBtn">${state.loading ? "Salvando…" : "Salvar na planilha"}</button>
    </div>`;
}

function minhasViagensView() {
  const rows = state.viagens
    .slice()
    .sort((a, b) => String(b.inicio || "").localeCompare(String(a.inicio || "")))
    .map(
      (v) => `
      <button type="button" class="cat-item" data-viagem-row="${v.sheetRow}">
        <span>
          <b>${esc(v.nome)}${isViagemAtiva(v) ? "" : " <small>(inativa)</small>"}</b>
          <small>${isoToBRShort(v.inicio) || "—"} a ${isoToBRShort(v.fim) || "—"} · previsto ${brl(v.previsto)}</small>
        </span>
        <span class="cat-amt">${brl(v.realizado)}</span>
      </button>`
    )
    .join("");
  return `
    <div class="scroll">
      <div class="hello">Cadastro de viagens</div>
      <div class="title-row">
        <div class="title">Viagens</div>
        <button type="button" class="linkish" data-refresh>${state.loading ? "…" : "Atualizar"}</button>
      </div>
      <p class="muted" style="font-size:12px;margin-top:6px">Marque <b>Ativa</b> para a viagem aparecer na aba Despesas. Lançamentos são alocados pelo grupo no editar.</p>
      <button type="button" class="save" id="btnNovaViagem" style="margin-top:14px">Nova viagem</button>
      ${rows || `<div class="empty" style="margin-top:16px">Nenhuma viagem cadastrada.</div>`}
    </div>`;
}

function viagemCadastroSheetView() {
  if (!state.viagemSheetOpen) return "";
  const f = state.viagemCadastroForm;
  const deleteOverlay =
    state.viagemDeleteConfirm && state.viagemEditingRow
      ? `
      <div class="sheet-confirm" id="confirmDeleteViagem">
        <div class="confirm-box">
          <h3>Excluir viagem?</h3>
          <p>Deseja excluir <strong>${esc(state.viagemDeleteConfirm.nome)}</strong>? Os lançamentos em Gastos na viagem não são apagados.</p>
          <div class="confirm-actions">
            <button type="button" class="confirm-no" id="viagemDeleteNo">Não</button>
            <button type="button" class="confirm-yes" id="viagemDeleteYes">Sim</button>
          </div>
        </div>
      </div>`
      : "";
  return `
    <div class="sheet open" id="viagemSheet">
      <div class="sheet-head">
        <h2>${state.viagemEditingRow ? "Editar viagem" : "Nova viagem"}</h2>
        <div class="sheet-head-actions">
          ${state.viagemEditingRow ? `<button type="button" class="sheet-del" id="btnDeleteViagem" aria-label="Excluir viagem"><span>🗑</span></button>` : ""}
          <button type="button" class="ghost" id="closeViagemSheet" aria-label="Fechar">×</button>
        </div>
      </div>
      <div class="sheet-body">
        <div class="field"><label>Nome da viagem</label><input id="fViagemNome" value="${esc(f.nome)}" autocomplete="off" /></div>
        <div class="row2">
          <div class="field"><label>Data inicial</label><input id="fViagemIni" type="date" value="${esc(f.inicio)}" /></div>
          <div class="field"><label>Data final</label><input id="fViagemFim" type="date" value="${esc(f.fim)}" /></div>
        </div>
        <div class="field"><label>Gasto total previsto (R$)</label><input id="fViagemPrev" inputmode="decimal" value="${esc(f.previsto)}" placeholder="0,00" /></div>
        <label class="toggle check-toggle">
          <span>Ativa (aparece em Despesas)</span>
          <input type="checkbox" id="fViagemAtiva" ${f.ativa !== false ? "checked" : ""} />
        </label>
      </div>
      <button type="button" class="save" id="saveViagemBtn">${state.loading ? "Salvando…" : "Salvar na planilha"}</button>
      ${deleteOverlay}
    </div>`;
}

function unifiedDespesasListView({ subtitle, title, fabId, scrollId, emptyMsg }) {
  const hit = state.searchHitRow;
  const hitKind = state.searchHitKind;
  const sorted = sortedUnifiedExpenseEntries();
  const list = sorted
    .map(
      ({ d, kind }) => `
      <div class="item ${expenseItemGrupoClass(kind, d)}${d.sheetRow === hit && kind === hitKind ? " search-hit" : ""}" data-row="${d.sheetRow}" data-kind="${kind}" role="button" tabindex="0">
        <span class="check ${d.pago ? "yes" : ""}" data-toggle-kind="${kind}" data-toggle-row="${d.sheetRow}">${d.pago ? "✓" : ""}</span>
        <span class="mid"><b>${esc(d.descricao || "(sem descrição)")}</b><small>${despListSubline(d, kind, { showGrupo: true })}</small></span>
        <span class="right">${expensePgtoIconHtml(d.tipoPgto)}<b>${brl(despValor(d))}</b><span class="pill ${pillClass(despesaStatusLabel(d))}">${esc(despesaStatusLabel(d))}</span></span>
      </div>`
    )
    .join("");
  return `
    <div class="scroll" id="${scrollId}">
      <div class="hello">${esc(subtitle)}</div>
      <div class="title-row">
        <div class="title">${esc(title)}</div>
        <div class="sort-btns">
          <button type="button" class="linkish" data-refresh>${state.loading ? "…" : "Atualizar"}</button>
          <button type="button" class="sort-btn ${state.despSort === "descricao" ? "on" : ""}" data-sort="descricao">descr</button>
          <button type="button" class="sort-btn ${state.despSort === "vencimento" ? "on" : ""}" data-sort="vencimento">vencto</button>
          <button type="button" class="sort-btn ${state.despSort === "pgto" ? "on" : ""}" data-sort="pgto">Pgto</button>
          <button type="button" class="sort-btn ${state.despSort === "valor" ? "on" : ""}" data-sort="valor">valor</button>
          <button type="button" class="sort-btn ${state.despSort === "lancto" ? "on" : ""}" data-sort="lancto">Lancto</button>
        </div>
      </div>
      <input class="search" id="q" placeholder="Buscar descrição (Enter destaca) · valor ou data dd/mm/aa" value="${esc(state.query)}" />
      ${listaGrupoFiltroToolbarHtml()}
      <div class="chips">
        <button type="button" class="chip ${state.filtro === "todas" ? "on" : ""}" data-filtro="todas">Todas</button>
        <button type="button" class="chip ${state.filtro === "pagar" ? "on" : ""}" data-filtro="pagar">A pagar</button>
        <button type="button" class="chip ${state.despesasShowAll ? "on" : ""}" data-despesas-todas-datas>Todas as datas</button>
        ${state.catFilter ? `<button type="button" class="chip chip-cat on" data-clear-cat>✕ ${esc(state.catFilter)}</button>` : ""}
      </div>
      ${list || `<div class="empty">${esc(emptyMsg)}</div>`}
    </div>
    <button type="button" class="fab" id="${fabId}">+</button>`;
}

function fluxoDailyChartHtml(rows) {
  const data = (rows || []).slice().sort((a, b) => a.dia.localeCompare(b.dia));
  if (!data.length) return "";

  const gW = 28;
  const pad = { l: 6, r: 10, t: 10, b: 30 };
  const movH = 92;
  const salH = 76;
  const gap = 12;
  const W = pad.l + data.length * gW + pad.r;
  const H = pad.t + movH + gap + salH + pad.b;
  const movBase = pad.t + movH;
  const salTop = pad.t + movH + gap;
  const salBase = salTop + salH;

  const maxMov = Math.max(1, ...data.map((r) => Math.max(num(r.despesas), num(r.receitas))));
  const saldos = data.map((r) => num(r.saldoFinal));
  let salMin = Math.min(...saldos);
  let salMax = Math.max(...saldos);
  const padSal = Math.max((salMax - salMin) * 0.08, 50);
  salMin -= padSal;
  salMax += padSal;
  const salRange = salMax - salMin || 1;

  const svg = [];
  const barW = 10;
  data.forEach((r, i) => {
    const cx = pad.l + i * gW + gW / 2;
    const rec = num(r.receitas);
    const desp = num(r.despesas);
    const rh = rec ? Math.max((rec / maxMov) * (movH - 6), 2) : 0;
    const dh = desp ? Math.max((desp / maxMov) * (movH - 6), 2) : 0;
    if (rh) {
      svg.push(
        `<rect x="${cx - barW - 1}" y="${movBase - rh}" width="${barW - 2}" height="${rh}" fill="#059669" rx="2" opacity="0.92"/>`
      );
    }
    if (dh) {
      svg.push(
        `<rect x="${cx + 2}" y="${movBase - dh}" width="${barW - 2}" height="${dh}" fill="#e11d48" rx="2" opacity="0.92"/>`
      );
    }
    const day = r.dia.slice(8, 10);
    svg.push(`<text x="${cx}" y="${H - 10}" text-anchor="middle" class="flux-chart-tick">${day}</text>`);
  });

  const pts = data
    .map((r, i) => {
      const cx = pad.l + i * gW + gW / 2;
      const sy = salBase - ((num(r.saldoFinal) - salMin) / salRange) * (salH - 8);
      return `${cx},${sy}`;
    })
    .join(" ");
  svg.push(`<line x1="${pad.l}" y1="${salBase}" x2="${W - pad.r}" y2="${salBase}" stroke="#e2e8f0" stroke-width="1"/>`);
  svg.push(`<polyline points="${pts}" fill="none" stroke="#0f766e" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/>`);
  data.forEach((r, i) => {
    const cx = pad.l + i * gW + gW / 2;
    const sy = salBase - ((num(r.saldoFinal) - salMin) / salRange) * (salH - 8);
    svg.push(`<circle cx="${cx}" cy="${sy}" r="3" fill="#0f766e" stroke="#fff" stroke-width="1.5"/>`);
  });

  return `
    <div class="flux-chart-card">
      <div class="flux-chart-legend">
        <span><i class="sw in"></i> Entradas</span>
        <span><i class="sw out"></i> Saídas</span>
        <span><i class="sw bal"></i> Saldo final</span>
      </div>
      <div class="flux-chart-scroll" tabindex="0" aria-label="Gráfico dia a dia: arraste para ver todos os dias">
        <svg class="flux-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-hidden="true">
          ${svg.join("")}
        </svg>
      </div>
      <p class="flux-chart-hint">Barras: movimento do dia · linha: saldo ao fim do dia (esquerda → hoje)</p>
    </div>`;
}

function fluxoView() {
  const today = todayISO();
  const rows = fluxoRows();
  const last = rows.length ? rows[rows.length - 1] : null;
  const consMap = Object.fromEntries((state.fluxoDias || []).map((x) => [x.dia, x.consolidado]));
  const list = rows
    .slice()
    .reverse()
    .map((r) => {
      const mov = r.despesas || r.receitas;
      const isToday = r.dia === today;
      const cons = consMap[r.dia];
      const consHint = cons ? "Desfazer consolidação deste dia e dos anteriores" : "Consolidar este dia e os anteriores ainda abertos";
      return `<button type="button" class="flux-row ${isToday ? "today" : ""} ${mov ? "mov" : ""} ${cons ? "consolidado" : ""}" data-flux-dia="${esc(r.dia)}" title="${esc(consHint)}">
        <div class="flux-head">
          <b>${isoToBRShort(r.dia)}</b>
          ${isToday ? '<span class="flux-tag">hoje</span>' : ""}
          ${cons ? '<span class="flux-tag locked">consolidado</span>' : ""}
        </div>
        <div class="flux-grid">
          <div><span>Inicial</span><b>${brl(r.saldoInicial)}</b></div>
          <div><span>Saídas</span><b class="out">${r.despesas ? brl(r.despesas) : "—"}</b></div>
          <div><span>Entradas</span><b class="in">${r.receitas ? brl(r.receitas) : "—"}</b></div>
          <div><span>Final</span><b>${brl(r.saldoFinal)}</b></div>
        </div>
      </button>`;
    })
    .join("");
  return `
    <div class="scroll">
      <div class="hello">Movimentação diária</div>
      <div class="title">Fluxo de caixa</div>
      <div class="hero flux-hero">
        <div class="lbl">Saldo final ${last ? `(${isoToBRShort(last.dia)})` : ""}</div>
        <div class="val">${brl(last?.saldoFinal ?? state.saldoInicial ?? 0)}</div>
        <div class="sub">Saldo inicial do mês: ${brl(state.saldoInicial || 0)} (Config B12) · exibindo até hoje</div>
        ${state.ultimaConsolidacao ? `<div class="sub">Consolidado até ${isoToBRShort(state.ultimaConsolidacao)} — lançamentos nessa data ou anteriores estão travados</div>` : ""}
      </div>
      <div class="section">Por dia (mais recente primeiro)</div>
      <p class="flux-tap-hint">Toque em um dia para consolidar até ele ou desfazer consolidação dele e dos anteriores.</p>
      ${list || `<p class="muted">Defina o mês em Config para ver o fluxo.</p>`}
      ${rows.length ? `<div class="section">Gráfico do mês</div>${fluxoDailyChartHtml(rows)}` : ""}
    </div>`;
}

const PIE_CAT_COLORS = [
  "#0f766e",
  "#e11d48",
  "#d97706",
  "#7c3aed",
  "#0284c7",
  "#059669",
  "#db2777",
  "#4f46e5",
  "#ca8a04",
  "#64748b",
];

function categoriasGastoPainel() {
  const totals = {};
  despesasPainelDataset().forEach((d) => {
    const cat = String(d.categoria || "Outros").trim() || "Outros";
    const v = despValor(d);
    totals[cat] = (totals[cat] || 0) + v;
  });
  const entries = Object.entries(totals)
    .map(([categoria, valor]) => ({ categoria, valor }))
    .filter((x) => x.valor > 0)
    .sort((a, b) => b.valor - a.valor);
  const total = entries.reduce((a, x) => a + x.valor, 0);
  return { entries, total };
}

function painelCategoriasPieHtml() {
  const { entries, total } = categoriasGastoPainel();
  if (!entries.length) {
    return `<div class="empty pie-empty">Sem lançamentos no período para o gráfico.</div>`;
  }
  let acc = 0;
  const slices = entries.map((e, i) => {
    const share = (e.valor / total) * 100;
    const start = acc;
    acc += share;
    return {
      ...e,
      color: PIE_CAT_COLORS[i % PIE_CAT_COLORS.length],
      pct: share,
      start,
      end: acc,
    };
  });
  const gradient = slices.map((s) => `${s.color} ${s.start}% ${s.end}%`).join(", ");
  const legend = slices
    .map(
      (s) => `
      <button type="button" class="pie-leg-row" data-pie-cat="${esc(s.categoria)}" title="Ver despesas de ${esc(s.categoria)}">
        <span class="pie-swatch" style="background:${s.color}"></span>
        <span class="pie-leg-mid"><b>${esc(s.categoria)}</b><small>${pct(s.pct)}</small></span>
        <span class="pie-leg-val">${brl(s.valor)}</span>
      </button>`
    )
    .join("");
  return `
    <div class="pie-card">
      <p class="pie-hint">Valor por categoria no período · toque para ver os lançamentos</p>
      <div class="pie-layout">
        <div class="pie-wrap">
          <div class="pie-chart" style="background:conic-gradient(${gradient})" role="img" aria-label="Gastos por categoria"></div>
          <div class="pie-hole"><span>${brl(total)}</span><small>total</small></div>
        </div>
        <div class="pie-legend">${legend}</div>
      </div>
    </div>`;
}

function painelView(m) {
  const { start, end } = painelPeriodBounds();
  return `
    <div class="scroll">
      ${renderInstallHint()}
      <div class="topbar">
        <div class="hello">Olá, ${esc(state.nome)} <span class="app-ver">v${APP_VERSION}</span></div>
        <div class="topbar-actions">
          <button type="button" class="btn-orc-mini" id="btnOrcamento">Categorias</button>
          ${renderFullscreenBarBtn()}
          <button type="button" class="linkish" data-refresh id="btnReload">${state.loading ? "Atualizando…" : "Atualizar"}</button>
        </div>
      </div>
      <div class="period-row">
        <label class="period-field"><span>Início</span><input type="date" id="painelDe" value="${esc(start)}" /></label>
        <label class="period-field"><span>Fim</span><input type="date" id="painelAte" value="${esc(end)}" /></label>
        <button type="button" class="period-go" data-refresh id="btnPainelPeriod">Atualizar</button>
      </div>
      <div class="lista-grupo-toolbar painel-grupo-toolbar">
        <label class="grupo-filtro-field"><span>Grupo</span>${grupoFiltroSelectHtml("painelGrupoFiltro", state.grupoFiltro)}</label>
        ${somenteRecorrentesFilterHtml({ short: true })}
      </div>
      <div class="grid2">
        <div class="kpi"><span>VALOR</span><b style="color:var(--rose)">${brl(m.valorPago)}</b><small class="kpi-hint">só pagas</small></div>
        <div class="kpi"><span>A PAGAR</span><b style="color:var(--violet)">${brl(m.pagar)}</b><small class="kpi-hint">em aberto</small></div>
        <div class="kpi"><span>RECORRENTES</span><b style="color:var(--teal)">${brl(m.recorrentesPagas)}</b><small class="kpi-hint">recorrentes já pagas</small></div>
        <div class="kpi"><span>RECORRENTES FUTUROS</span><b style="color:var(--amber)">${brl(m.recorrentesFuturos)}</b><small class="kpi-hint">recorrentes não pagas</small></div>
      </div>
      <div class="section">Resumo</div>
      <div class="alert"><span class="dot" style="background:var(--teal)"></span> Total no período: ${brl(m.totalPeriodo)} · Pagas: ${brl(m.valorPago)} · Em aberto: ${brl(m.pagar)}</div>
      <div class="alert"><span class="dot" style="background:${m.atrasadas ? "var(--rose)" : m.breve ? "var(--amber)" : "var(--emerald)"}"></span> ${m.atrasadas ? `${m.atrasadas} conta(s) atrasada(s)` : m.breve ? `${m.breve} conta(s) vencem em breve` : "Nenhuma conta atrasada no período"}</div>
      <div class="section">Gastos por categoria</div>
      ${painelCategoriasPieHtml()}
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ""}
      ${state.hint ? `<div class="alert"><span class="dot" style="background:var(--amber)"></span> ${esc(state.hint)}</div>` : ""}
    </div>`;
}

function orcamentoBody(m) {
  const rows = state.orcamento
    .filter((o) => isOrcamentoDataRow(o.categoria))
    .map((o) => {
      const uso = o.limite ? o.realizado / o.limite : 0;
      const color = uso > 1 ? "var(--rose)" : uso >= 0.9 ? "var(--amber)" : "var(--teal)";
      const sit = o.situacao || (uso > 1 ? "estourou" : uso >= 0.9 ? "atenção" : "no limite");
      return `<div class="cat">
        <div style="display:flex;justify-content:space-between;font-size:13px"><b>${esc(o.categoria)}</b><span>${brl(o.realizado)}</span></div>
        <div class="track" style="margin-top:8px"><div class="fill" style="width:${Math.min(uso * 100, 120)}%;background:${color}"></div></div>
        <small>Limite ${brl(o.limite)} · ${esc(sit)}</small>
      </div>`;
    })
    .join("");
  const deg = Math.min(m.usoLimite, 1) * 360;
  const { start, end } = painelPeriodBounds();
  const periodLbl =
    start && end ? `${isoToBRShort(start)} a ${isoToBRShort(end)}` : `${state.mes} ${state.ano}`;
  return `
      <div class="ring-wrap">
        <div class="ring" style="background:conic-gradient(var(--teal) 0 ${deg}deg,#e2e8f0 ${deg}deg 360deg)"><i>${Math.round(m.usoLimite * 100)}%</i></div>
        <div>
          <div style="font-size:12px;color:var(--muted)">Painel · ${esc(periodLbl)}</div>
          <div style="font-weight:700;margin-top:4px">${brl(m.realizado)} / ${brl(m.limite)}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:4px">Restam ${brl(Math.max(m.limite - m.realizado, 0))} no período</div>
        </div>
      </div>
      <div class="section">Por categoria</div>
      ${rows || `<div class="empty">Sem categorias no período do Painel.</div>`}`;
}

function orcamentoOverlay(m) {
  return `
    <div class="sheet orc-sheet ${state.orcamentoOpen ? "open" : ""}" id="orcSheet">
      <div class="sheet-head">
        <h2>Categorias</h2>
        <div class="sheet-head-actions">
          <button type="button" class="ghost" id="closeOrcamento" aria-label="Fechar">×</button>
        </div>
      </div>
      <div class="sheet-body">${orcamentoBody(m)}</div>
    </div>`;
}

function mesMoneyCell(n, full) {
  if (n == null) return "—";
  const short = brlShort(n);
  if (!full) return short;
  return `<span title="${esc(full)}">${esc(short)}</span>`;
}

function mesView() {
  const rows = mesSummaries();
  const workKey = workMonthKey();
  const body = rows
    .map((r) => {
      const on = r.key === workKey || r.isCurrent ? " mes-row-on" : "";
      const fullIni = r.saldoInicial != null ? brl(r.saldoInicial) : "";
      const fullFin = r.saldoFinal != null ? brl(r.saldoFinal) : "";
      const fullRec = brl(r.receitas);
      const fullDesp = brl(r.despesas);
      return `<tr class="${on}">
        <td>${esc(r.label)}</td>
        <td>${r.saldoInicial != null ? mesMoneyCell(r.saldoInicial, fullIni) : "—"}</td>
        <td class="in"><span title="${esc(fullRec)}">${esc(brlShort(r.receitas))}</span></td>
        <td class="out"><span title="${esc(fullDesp)}">${esc(brlShort(r.despesas))}</span></td>
        <td><b>${r.saldoFinal != null ? mesMoneyCell(r.saldoFinal, fullFin) : "—"}</b></td>
      </tr>`;
    })
    .join("");
  return `
    <div class="scroll">
      <div class="hello">Totais realizados</div>
      <div class="title">Mês</div>
      <p class="mes-hint">Receitas e despesas pela data de recebimento/pagamento. SaldoIni no 1º dia do mês (Config no mês selecionado). SaldoFin no último dia do mês ou até hoje no mês corrente.</p>
      <div class="mes-table-wrap">
        <table class="mes-table">
          <thead>
            <tr>
              <th>Mês</th>
              <th>SaldoIni</th>
              <th>Receitas</th>
              <th>Despesas</th>
              <th>SaldoFin</th>
            </tr>
          </thead>
          <tbody>
            ${body || `<tr><td colspan="5" class="mes-empty">Nenhum lançamento realizado encontrado.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
}

function despesasView() {
  syncPainelPeriodForListTabs();
  const totalAll =
    state.despesas.length + state.alaskaDespesas.length + state.gastosViagem.length;
  const n = filteredUnifiedExpenseEntries().length;
  const filtroLbl = grupoFiltroLabel(state.grupoFiltro);
  let sub;
  let emptyMsg;
  if (state.despesasShowAll) {
    sub = `${filtroLbl} · Todas as datas · ${n} visíveis (${totalAll} no total)`;
    emptyMsg = "Nenhum lançamento neste filtro. Toque no + para lançar.";
  } else {
    sub = `${filtroLbl} · ${painelPeriodTitleLabel()} · ${n} no período (${totalAll} no total)`;
    emptyMsg = "Nenhum lançamento neste período/filtro. Ajuste datas no Painel ou toque em Todas as datas.";
  }
  return unifiedDespesasListView({
    subtitle: sub,
    title: "Despesas",
    fabId: "fab",
    scrollId: "despScroll",
    emptyMsg,
  });
}

function receitasView() {
  const rm = receitasMetrics();
  const list = monthReceitas()
    .slice()
    .sort((a, b) => {
      const va = a.vencimento?.slice(0, 10) || "";
      const vb = b.vencimento?.slice(0, 10) || "";
      return vb.localeCompare(va);
    })
    .map(
      (r) => `
      <button type="button" class="item" data-row="${r.sheetRow}" data-kind="receita">
        <span class="check ${r.pago ? "yes" : ""}" data-toggle-rec="${r.sheetRow}">${r.pago ? "✓" : ""}</span>
        <span class="mid"><b>${esc(r.descricao || r.categoria || "(sem descrição)")}</b><small>${esc(r.categoria)} · ${r.vencimento ? isoToBR(r.vencimento) : ""}</small></span>
        <span class="right"><b>${brl(r.pago ? r.realizado || r.previsto : r.previsto)}</b><span class="pill ${pillClass(receitaStatusLabel(r))}">${esc(receitaStatusLabel(r))}</span></span>
      </button>`
    )
    .join("");
  return `
    <div class="scroll">
      <div class="hello">Entradas do mês</div>
      <div class="title">Receitas</div>
      <div class="grid2" style="margin-top:10px">
        <div class="kpi"><span>PREVISTO</span><b>${brl(rm.previsto)}</b></div>
        <div class="kpi"><span>REALIZADO</span><b style="color:var(--emerald)">${brl(rm.realizado)}</b></div>
      </div>
      ${rm.atrasadas ? `<div class="alert" style="margin-top:10px"><span class="dot" style="background:var(--rose)"></span> ${rm.atrasadas} receita(s) atrasada(s)</div>` : ""}
      <div class="section">Lançamentos</div>
      ${list || `<div class="empty">Nenhuma receita neste mês. Toque no + para lançar.</div>`}
    </div>
    <button type="button" class="fab" id="fabRec">+</button>`;
}

function sheetView() {
  const f = state.form;
  const L = state.listas;
  const isRec = state.sheetKind === "receita";
  const aloc = f.alocacaoGrupo || state.form.alocacaoGrupo || GRUPO_DESPESAS;
  const isAlaska = !isRec && aloc === GRUPO_ALASCA;
  const isGastoViagem = !isRec && isGrupoViagem(aloc);
  const catOpts = isAlaska
    ? L.categoriasAlasca?.length
      ? L.categoriasAlasca
      : categoriasNomesForKind("alasca")
    : L.categoriasDespesas?.length
      ? L.categoriasDespesas
      : L.categorias;
  const body = isRec
    ? `
        <div class="field"><label>Descrição</label><input id="fDesc" value="${esc(f.descricao)}" placeholder="Ex.: Salário março" /></div>
        <div class="field"><label>Fonte</label><select id="fFonte">${options(L.fontes, f.fonte || f.categoria)}</select></div>
        <div class="row2">
          <div class="field"><label>Previsto</label><input id="fPrev" inputmode="decimal" value="${esc(f.previsto)}" placeholder="0,00" /></div>
          <div class="field"><label>Data prevista</label><input id="fVenc" type="date" value="${esc(f.vencimento)}" /></div>
        </div>
        <div class="toggle">Já recebi <div class="switch ${f.pago ? "on" : ""}" id="pagoSwitch"><i></i></div></div>
        <div class="field ${f.pago ? "" : "hidden"}" id="realizadoField">
          <label>Realizado</label><input id="fReal" inputmode="decimal" value="${esc(f.realizado)}" placeholder="0,00" />
        </div>
        <div class="field ${f.pago ? "" : "hidden"}" id="recbField">
          <label>Recebimento</label><input id="fRecb" type="date" value="${esc(f.dataRecebimento || f.vencimento || "")}" />
        </div>
        <div class="row2">
          <div class="field"><label>Conta</label><select id="fConta">${options(L.contas, f.conta)}</select></div>
          <div class="field"><label>Observações</label><input id="fObs" value="${esc(f.observacoes)}" placeholder="Opcional" /></div>
        </div>`
    : `
        <div class="field"><label>Descrição</label><input id="fDesc" value="${esc(f.descricao)}" placeholder="Ex.: IPTU casa da praia" /></div>
        <div class="field"><label>Grupo</label>${grupoFiltroSelectHtml("fAlocacaoGrupo", aloc, {
          forAlocacao: true,
          extraTripNome: isGastoViagem ? f.viagem || viagemNomeFromGrupo(aloc) : "",
        })}</div>
        <div class="field"><label>Categoria</label><select id="fCat">${options(catOpts, f.categoria)}</select></div>
        ${
          state.editingRow
            ? `<div class="field"><label>Lançamento</label><p class="field-static">${esc(
                formatDtLancamentoDisplay(f.dtLancamento) || "—"
              )}</p></div>`
            : ""
        }
        <div class="row2">
          <div class="field"><label>Valor</label><input id="fValor" inputmode="decimal" value="${esc(fmtDespesaValorInput(f))}" placeholder="0,00" /></div>
          <div class="field"><label>Vencimento</label><input id="fVenc" type="date" value="${esc(f.vencimento)}" /></div>
        </div>
        <div class="field">
          <label>Data de pagamento</label>
          <input id="fPgto" type="date" value="${esc(f.dataPagamento || "")}" />
          <small class="kpi-hint">Ao marcar como pago, vencimento e pagamento usam a mesma data</small>
        </div>
        <div class="toggle">Já paguei <div class="switch ${f.pago ? "on" : ""}" id="pagoSwitch"><i></i></div></div>
        <div class="field">
          <label>Tipo de pgto</label>
          <select id="fTipoPgto">${options(L.pagamentos, f.tipoPgto)}</select>
        </div>
        <label class="toggle check-toggle">
          <span>Recorrente</span>
          <input type="checkbox" id="fRecorrenteChk" ${isRecorrenteSim(f.recorrente) ? "checked" : ""} />
        </label>
        <button type="button" class="more" id="moreBtn">${state.moreOpen ? "Menos detalhes" : "Mais detalhes"}</button>
        <div class="${state.moreOpen ? "" : "hidden"}" id="extra">
          <div class="row2">
            <div class="field"><label>Tipo</label><select id="fTipo">${options(L.tipos, f.tipo)}</select></div>
            <div class="field"><label>Prioridade</label><select id="fPrio">${options(L.prioridades, f.prioridade)}</select></div>
          </div>
          <div class="row2">
            <div class="field"><label>Conta</label><select id="fConta">${options(L.contas, f.conta)}</select></div>
            <div class="field"><label>Parcela</label><input id="fParc" value="${esc(f.parcela)}" placeholder="Ex.: 3/12" /></div>
          </div>
          <div class="field"><label>Observações</label><input id="fObs" value="${esc(f.observacoes)}" placeholder="Opcional" /></div>
        </div>`;
  const editingDesp =
    !isRec &&
    state.editingRow &&
    (state.sheetKind === "despesa" || state.sheetKind === "alasca" || state.sheetKind === "gastoviagem");
  const deleteOverlay =
    state.deleteConfirm && editingDesp
      ? `
      <div class="sheet-confirm" id="confirmDelete">
        <div class="confirm-box">
          <h3>Excluir lançamento?</h3>
          <p>Deseja excluir <strong>${esc(state.deleteConfirm.descricao)}</strong>?</p>
          <div class="confirm-actions">
            <button type="button" class="confirm-no" id="deleteNo">Não</button>
            <button type="button" class="confirm-yes" id="deleteYes">Sim</button>
          </div>
        </div>
      </div>`
      : "";
  return `
    <div class="sheet ${state.sheetOpen ? "open" : ""}" id="sheet">
      <div class="sheet-head">
        <h2>${
          state.editingRow ? (isRec ? "Editar receita" : "Editar despesa") : isRec ? "Nova receita" : "Nova despesa"
        }</h2>
        <div class="sheet-head-actions">
          ${editingDesp ? `<button type="button" class="sheet-del" id="btnDeleteDesp" aria-label="Excluir despesa"><span>🗑</span></button>` : ""}
          <button type="button" class="ghost" id="closeSheet" aria-label="Fechar">×</button>
        </div>
      </div>
      <div class="sheet-body">${body}</div>
      <button type="button" class="save" id="saveBtn">${state.loading ? "Salvando…" : "Salvar na planilha"}</button>
      ${deleteOverlay}
    </div>`;
}

function appView() {
  const m = metrics();
  let body = "";
  if (state.tab === "painel") body = painelView(m);
  else if (state.tab === "despesas") body = despesasView();
  else if (state.tab === "categorias") body = categoriasView();
  else if (state.tab === "viagens") body = minhasViagensView();
  else if (state.tab === "alasca" || state.tab === "gastosviagem") {
    state.tab = "despesas";
    body = despesasView();
  }
  else body = painelView(m);
  const orc = state.orcamentoOpen ? orcamentoOverlay(m) : "";
  return `<div class="app ${state.loading ? "busy" : ""}">${body}${bottomDock()}${orc}${categoriaSheetView()}${viagemCadastroSheetView()}${sheetView()}${recorrenteNextOverlayHtml()}
    <div class="toast ${state.toast ? "show" : ""}">${esc(state.toast)}</div></div>`;
}

function recorrenteNextOverlayHtml() {
  if (!state.recorrenteNextPrompt) return "";
  const f = state.recorrenteNextPrompt.form;
  const prox = addMonthsSameDayISO(f.vencimento);
  const proxBr = prox ? isoToBR(prox) : "—";
  return `
    <div class="confirm-overlay" id="recorrenteNextOverlay" role="dialog" aria-modal="true">
      <div class="confirm-box">
        <h3>Lançar previsão no mês seguinte?</h3>
        <p>Deseja criar uma previsão de <strong>${esc(f.descricao || "esta despesa")}</strong> com vencimento em <strong>${esc(proxBr)}</strong> (mesmo dia do mês seguinte)?</p>
        <div class="confirm-actions">
          <button type="button" class="confirm-no" id="recorrenteNextNo">Não</button>
          <button type="button" class="confirm-yes" id="recorrenteNextYes" style="background:var(--teal)">Sim</button>
        </div>
      </div>
    </div>`;
}

function closeRecorrenteNextPrompt() {
  state.recorrenteNextPrompt = null;
  render();
}

async function saveRecurringNextMonth() {
  const p = state.recorrenteNextPrompt;
  if (!p) return;
  state.recorrenteNextPrompt = null;
  const nextVenc = addMonthsSameDayISO(p.form.vencimento);
  if (!nextVenc) {
    showToast("Informe um vencimento válido antes de repetir.");
    render();
    return;
  }
  const kind = resolveExpenseKind(p.sheetKind);
  if (hasRecurringLancamentoOnDate(kind, p.form, nextVenc)) {
    showToast(`Já há um lançamento igual com vencimento em ${isoToBR(nextVenc)}.`);
    render();
    return;
  }
  state._skipRecurringPrompt = true;
  state.sheetKind = kind;
  state.editingRow = null;
  state.form = { ...blankForm(kind), ...p.form };
  state.form.vencimento = nextVenc;
  state.form.pago = false;
  state.form.realizado = "";
  state.form.dataPagamento = "";
  state.form.recorrente = "Sim";
  state.form.alocacaoGrupo = kindToAlocacaoGrupo(kind, p.form.viagem);
  try {
    await saveSheet({ explicitKind: kind });
  } finally {
    state._skipRecurringPrompt = false;
  }
}

function scrollToSearchHit() {
  if (!state.searchHitRow) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const sel = state.searchHitKind
        ? `.item[data-row="${state.searchHitRow}"][data-kind="${state.searchHitKind}"]`
        : `.item[data-row="${state.searchHitRow}"]`;
      document.querySelector(sel)?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  });
}

function render() {
  updateSearchHit();
  const root = document.getElementById("root");
  const ready = state.clientId && state.spreadsheetId && state.token;
  const active = document.activeElement;
  const activeId = active?.id;
  const sel = active && active.selectionStart;
  if (state.booting) root.innerHTML = loadingView();
  else if (ready) root.innerHTML = appView();
  else root.innerHTML = loginView();
  bind();
  if (activeId) {
    const el = document.getElementById(activeId);
    if (el) {
      const focusOpts = activeId === "q" ? { preventScroll: true } : undefined;
      el.focus(focusOpts);
      if (typeof sel === "number" && el.setSelectionRange) {
        try { el.setSelectionRange(sel, sel); } catch (_) {}
      }
    }
  }
  scrollToSearchHit();
}

function readFormFromDom() {
  if (!state.sheetOpen) return;
  const $ = (id) => document.getElementById(id);
  if (!$("fDesc")) return;
  state.form.descricao = $("fDesc").value;
  if ($("fPrev")) state.form.previsto = $("fPrev").value;
  if ($("fValor")) state.form.valor = $("fValor").value;
  state.form.vencimento = $("fVenc").value;
  if ($("fReal")) state.form.realizado = $("fReal").value;
  if ($("fFonte")) {
    state.form.fonte = $("fFonte").value;
    state.form.conta = $("fConta").value;
    state.form.observacoes = $("fObs").value;
  }
  if ($("fPgto")) state.form.dataPagamento = $("fPgto").value;
  if ($("fTipoPgto")) state.form.tipoPgto = $("fTipoPgto").value;
  if ($("fRecb")) state.form.dataRecebimento = $("fRecb").value;
  if ($("fAlocacaoGrupo")) {
    state.form.alocacaoGrupo = $("fAlocacaoGrupo").value;
    if (grupoAlocacaoToKind(state.form.alocacaoGrupo) === "gastoviagem") {
      state.form.viagem = viagemNomeFromGrupo(state.form.alocacaoGrupo);
    }
  }
  if ($("fCat")) {
    state.form.categoria = $("fCat").value;
    state.form.tipo = $("fTipo").value;
    state.form.prioridade = $("fPrio").value;
    state.form.conta = $("fConta").value;
    if ($("fRecorrenteChk")) state.form.recorrente = $("fRecorrenteChk").checked ? "Sim" : "Não";
    state.form.parcela = $("fParc") ? $("fParc").value : state.form.parcela;
    state.form.observacoes = $("fObs").value;
  }
}

function openNew(kind = "despesa") {
  state.editingRow = null;
  state._editOriginalKind = null;
  state.moreOpen = false;
  const aloc = defaultAlocacaoFromFiltro();
  const expenseKind = kind === "receita" ? "receita" : grupoAlocacaoToKind(aloc);
  state.sheetKind = expenseKind;
  state.form = blankForm(expenseKind === "receita" ? "receita" : "despesa");
  if (expenseKind !== "receita") {
    state.form.alocacaoGrupo = aloc;
    const opts =
      expenseKind === "alasca"
        ? state.listas.categoriasAlasca
        : state.listas.categoriasDespesas;
    const fallback = state.listas.categorias;
    const pick = (opts && opts[0]) || (fallback && fallback[0]);
    if (pick) state.form.categoria = pick;
    if (expenseKind === "gastoviagem") {
      state.form.viagem =
        viagemNomeFromGrupo(aloc) || viagensAtivas()[0]?.nome || state.viagens[0]?.nome || "";
    }
  }
  if (kind === "receita" && state.listas.fontes[0]) state.form.fonte = state.listas.fontes[0];
  state.sheetOpen = true;
  render();
}

function openEdit(row, kind = "despesa") {
  const list =
    kind === "receita"
      ? state.receitas
      : kind === "alasca"
        ? state.alaskaDespesas
        : kind === "gastoviagem"
          ? state.gastosViagem
          : state.despesas;
  const d = list.find((x) => x.sheetRow === row);
  if (!d) return;
  state.editingRow = row;
  state.sheetKind = kind;
  state._editOriginalKind = kind;
  state.moreOpen = false;
  if (kind === "receita") {
    state.form = {
      pago: d.pago,
      descricao: d.descricao,
      fonte: d.categoria,
      vencimento: d.vencimento || todayISO(),
      previsto: fmtMoneyInput(d.previsto),
      realizado: fmtMoneyInput(d.realizado),
      dataRecebimento: d.dataRecebimento || d.vencimento || "",
      conta: d.conta || "Nubank",
      observacoes: d.observacoes,
    };
  } else {
    state.form = {
      pago: d.pago,
      descricao: d.descricao,
      categoria: d.categoria,
      tipo: d.tipo || "Variável",
      vencimento: d.vencimento || todayISO(),
      prioridade: d.prioridade || "Média",
      valor: fmtDespesaValorInput(d),
      dataPagamento: d.dataPagamento || "",
      tipoPgto: d.tipoPgto || "Crédito",
      conta: d.conta || "Nubank",
      recorrente: d.recorrente || "Não",
      parcela: d.parcela,
      observacoes: d.observacoes,
      viagem: d.viagem || "",
      dtLancamento: d.dtLancamento || "",
      alocacaoGrupo: kindToAlocacaoGrupo(kind, d.viagem),
    };
  }
  state.sheetOpen = true;
  render();
}

async function deleteExpenseRowOnly(row, kind) {
  const sheetId =
    kind === "alasca"
      ? await getAlaskaSheetId()
      : kind === "gastoviagem"
        ? await getGastosViagemSheetId()
        : await getDespesasSheetId();
  await api(":batchUpdate", {
    method: "POST",
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: { sheetId, dimension: "ROWS", startIndex: row - 1, endIndex: row },
          },
        },
      ],
    }),
  });
}

function despesaDataStartRow(meta) {
  const hr = meta?.headerRow > 0 ? meta.headerRow : 3;
  return Math.max(hr + 2, DESP_DATA_START);
}

function despesaRowHasData(r) {
  if (!r || !r.length) return false;
  const desc = String(r[DESP_COL.descricao] ?? "").trim();
  const cat = String(r[DESP_COL.categoria] ?? "").trim();
  const viagem = String(r[DESP_COL.viagem] ?? r[22] ?? "").trim();
  if (desc || cat || viagem) return true;
  return truthy(r[DESP_COL.pago] ?? r[0]);
}

function firstEmptyRow(meta, rows, sheetValues) {
  const start = despesaDataStartRow(meta);
  const used = new Set(rows.map((d) => d.sheetRow));
  if (sheetValues?.length) {
    for (let r = start; r <= sheetValues.length; r++) {
      if (despesaRowHasData(sheetValues[r - 1])) used.add(r);
    }
  }
  for (let r = start; r < start + 400; r++) {
    if (!used.has(r)) return r;
  }
  return start + rows.length;
}

/** Lê a coluna A–D na planilha e devolve a próxima linha livre (evita sobrescrever se o parse falhou). */
async function resolveNewDespRow(sheetTitle, meta, rows) {
  const start = despesaDataStartRow(meta);
  const used = new Set(rows.map((d) => d.sheetRow));
  try {
    const snap = await batchGetRanges([sheetRange(sheetTitle, `A${start}:W${start + 399}`)]);
    const block = snap.valueRanges?.[0]?.values || [];
    for (let i = 0; i < block.length; i++) {
      if (despesaRowHasData(block[i])) used.add(start + i);
    }
  } catch (_) {}
  for (let r = start; r < start + 400; r++) {
    if (!used.has(r)) return r;
  }
  return start + used.size;
}

async function saveSheet(opts = {}) {
  if (state._saveSheetBusy) return;
  readFormFromDom();
  const f = state.form;
  const origKind = state._editOriginalKind;
  const origRow = state.editingRow;
  let kind =
    state.sheetKind === "receita"
      ? "receita"
      : opts.explicitKind
        ? normalizeExpenseKind(opts.explicitKind)
        : grupoAlocacaoToKind(f.alocacaoGrupo || GRUPO_DESPESAS);
  if (kind === "gastoviagem") {
    f.viagem = viagemNomeFromGrupo(f.alocacaoGrupo) || String(f.viagem || "").trim();
  }
  if (kind !== "receita") state.sheetKind = kind;
  const kindChanged = kind !== "receita" && origRow && origKind && origKind !== kind;
  const isRec = kind === "receita";
  const isAlaska = kind === "alasca";
  const isGastoViagem = kind === "gastoviagem";
  const offerRecurFollowUp =
    !state._skipRecurringPrompt &&
    !isRec &&
    (kind === "despesa" || kind === "alasca" || kind === "gastoviagem") &&
    isRecorrenteSim(f.recorrente);
  const savedFormSnap = offerRecurFollowUp
    ? {
        descricao: f.descricao,
        categoria: f.categoria,
        tipo: f.tipo,
        vencimento: f.vencimento,
        prioridade: f.prioridade,
        valor: formDespesaValor(f),
        tipoPgto: f.tipoPgto,
        conta: f.conta,
        parcela: f.parcela,
        observacoes: f.observacoes,
        viagem: f.viagem,
        recorrente: "Sim",
      }
    : null;
  const savedSheetKind = kind;
  if (isAlaska) {
    try {
      await getAlaskaSheetId();
    } catch {
      showToast("Aba Alasca não existe. Na planilha: Finanças → Configurar → Criar aba Alasca.");
      return;
    }
  }
  if (isGastoViagem) {
    if (!String(f.viagem || "").trim()) {
      showToast("Selecione a viagem.");
      return;
    }
    try {
      await getGastosViagemSheetId();
    } catch {
      showToast("Aba Gastos Viagem não encontrada. Finanças → Criar abas Viagens.");
      return;
    }
  }
  const label = isRec ? "fonte ou descrição" : "descrição";
  if (!f.descricao.trim() && !(isRec && f.fonte)) {
    showToast(`Preencha a ${label}.`);
    return;
  }
  if (!isRec && f.pago) syncDespesaDatasPago(f);
  const pagoErr = validatePagoRecebido(f, isRec ? "receita" : "despesa");
  if (pagoErr) {
    showToast(pagoErr);
    return;
  }
  if (!isRec && f.dataPagamento && !f.pago) {
    const err = validateDataMovimento(f.dataPagamento, "pagamento");
    if (err) {
      showToast(err);
      return;
    }
  }
  if (isRec) {
    const dt = f.dataRecebimento || (f.pago ? f.vencimento : "");
    if (dt) {
      const err = validateDataMovimento(dt, "recebimento");
      if (err) {
        showToast(err);
        return;
      }
    }
  }
  const baseIdx = { ...defaultDespIdx(), ...(state._despMeta?.idx || {}) };
  const idx = isRec
    ? (state._recMeta?.idx || {})
    : isGastoViagem
      ? defaultDespIdx()
      : isAlaska
        ? { ...baseIdx, ...(state._alaskaMeta?.idx || {}) }
        : { ...baseIdx, ...(state._despMeta?.idx || {}) };
  const sheet = sheetTitleForKind(
    isGastoViagem ? "gastoviagem" : isAlaska ? "alasca" : isRec ? "receita" : "despesa"
  );
  const meta = isRec
    ? state._recMeta
    : isGastoViagem
      ? state._gastosViagemMeta || {
          headerRow: state._despMeta?.headerRow ?? 3,
          idx: state._despMeta?.idx || {},
        }
      : isAlaska
        ? state._alaskaMeta || {
            headerRow: state._despMeta?.headerRow ?? 3,
            idx: state._despMeta?.idx || {},
          }
        : state._despMeta;
  const rows = isRec
    ? state.receitas
    : isGastoViagem
      ? state.gastosViagem
      : isAlaska
        ? state.alaskaDespesas
        : state.despesas;
  const sheetValues = isGastoViagem
    ? state._gastosViagemSheetValues
    : isAlaska
      ? state._alaskaSheetValues
      : state._despSheetValues;
  const row =
    kindChanged
      ? await resolveNewDespRow(sheet, meta, rows)
      : state.editingRow ||
        (isRec
          ? firstEmptyRow(meta, rows, sheetValues)
          : await resolveNewDespRow(sheet, meta, rows));
  if (!isRec && !state.editingRow && row < DESP_DATA_START) {
    showToast(`Gravação na linha ${row} inválida. Toque Atualizar e tente de novo.`);
    return;
  }
  const competencia =
    isGastoViagem && f.vencimento?.length >= 7
      ? `${f.vencimento.slice(0, 7)}-01`
      : `${state.ano}-${String(state.mesNum).padStart(2, "0")}-01`;
  const receitaPrevisto = num(f.previsto);
  const receitaRealizado = f.pago ? num(f.realizado || f.previsto) : num(f.realizado);
  const despesaValor = formDespesaValor(f);
  const writes = isRec
    ? {
        pago: f.pago,
        competencia: isoToBR(competencia),
        categoria: f.fonte || f.categoria,
        descricao: f.descricao.trim() || f.fonte,
        vencimento: isoToBR(f.vencimento),
        previsto: receitaPrevisto,
        realizado: f.pago ? receitaRealizado : receitaRealizado || "",
        conta: f.conta,
        observacoes: f.observacoes,
      }
    : {
        pago: f.pago,
        competencia: isoToBR(competencia),
        categoria: f.categoria,
        descricao: f.descricao.trim(),
        tipo: f.tipo,
        vencimento: isoToBR(f.vencimento),
        prioridade: f.prioridade,
        valor: despesaValor,
        conta: f.conta,
        recorrente: f.recorrente,
        parcela: f.parcela,
        observacoes: f.observacoes,
        tipoPgto: f.tipoPgto || "",
        viagem: isGastoViagem ? String(f.viagem || "").trim() : "",
      };
  if (!isRec && (kind === "despesa" || kind === "alasca" || kind === "gastoviagem")) {
    writes.dataPagamento = f.pago ? isoToBR(despesaDataPagamento(f)) : "";
    if (!state.editingRow) writes.dtLancamento = nowDateTimeBR();
  }
  if (isRec && idx.dataRecebimento != null) {
    writes.dataRecebimento = f.pago ? isoToBR(f.dataRecebimento || f.vencimento) : "";
  }
  const data = [];
  const valorColsWritten = new Set();
  for (const [field, value] of Object.entries(writes)) {
    if (field === "viagem" && !isGastoViagem) continue;
    if (!isRec && field === "valor") {
      for (const col of despesaValorWriteColumnIndices(idx)) {
        if (valorColsWritten.has(col)) continue;
        valorColsWritten.add(col);
        data.push({
          range: sheetRange(sheet, `${colLetter(col)}${row}`),
          values: [[value]],
        });
      }
      continue;
    }
    const col = isRec ? idx[field] : despColIdx(idx, field);
    if (col == null) continue;
    data.push({
      range: sheetRange(sheet, `${colLetter(col)}${row}`),
      values: [[value]],
    });
  }
  if (!isRec && data.length === 0) {
    showToast("Não foi possível montar a gravação na planilha. Toque Atualizar e tente de novo.");
    return;
  }
  state._saveSheetBusy = true;
  state.loading = true;
  render();
  try {
    await api("/values:batchUpdate?valueInputOption=USER_ENTERED", {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    });
    if (kindChanged && origRow) {
      try {
        await deleteExpenseRowOnly(origRow, origKind);
      } catch (moveErr) {
        showToast(
          `Salvo no novo grupo, mas não foi possível remover a linha antiga: ${moveErr.message || moveErr}`
        );
      }
    }
    state.sheetOpen = false;
    const savedRow = row;
    const excludeDupes = [];
    if (origRow && origKind) excludeDupes.push({ kind: origKind, sheetRow: origRow });
    if (!kindChanged && savedRow && kind !== "receita") {
      excludeDupes.push({ kind, sheetRow: savedRow });
    }
    const dupAviso =
      !isRec && !isRecorrenteSim(f.recorrente)
        ? avisoMesmoValorDespesa(f, kind, excludeDupes)
        : "";
    state.editingRow = null;
    state._editOriginalKind = null;
    showToast(`Salvo.${dupAviso || " Status e % calculam na planilha."}`, dupAviso ? 5200 : 2400);
    await refresh();
    if (savedFormSnap) {
      const nextVenc = addMonthsSameDayISO(savedFormSnap.vencimento);
      if (
        nextVenc &&
        !hasRecurringLancamentoOnDate(savedSheetKind, savedFormSnap, nextVenc)
      ) {
        state.recorrenteNextPrompt = { form: savedFormSnap, sheetKind: savedSheetKind };
        render();
      }
    }
  } catch (err) {
    state.loading = false;
    let msg = err.message || String(err);
    if (/unable to parse range/i.test(msg) && isAlaska) {
      msg =
        "Não foi possível gravar na aba Alasca. Confira se ela existe na planilha (Finanças → Criar aba Alasca) e toque Atualizar no app.";
    }
    if (/unable to parse range/i.test(msg) && isGastoViagem) {
      msg =
        "Não foi possível gravar em Gastos Viagem. Na planilha: Finanças → Criar abas Viagens + Gastos Viagem, depois Atualizar no app.";
    }
    state.error = msg;
    showToast(msg);
    render();
  } finally {
    state._saveSheetBusy = false;
  }
}

async function togglePago(row, ev, kind = "despesa") {
  ev.stopPropagation();
  const list =
    kind === "receita"
      ? state.receitas
      : kind === "alasca"
        ? state.alaskaDespesas
        : kind === "gastoviagem"
          ? state.gastosViagem
          : state.despesas;
  const sheet = sheetTitleForKind(kind);
  const d = list.find((x) => x.sheetRow === row);
  if (!d || d.idx?.pago == null) return;
  const next = !d.pago;
  if (next) {
    if (kind === "despesa" || kind === "alasca" || kind === "gastoviagem") {
      const dt = despesaDataPagamento(d);
      if (!dt) {
        showToast("Informe o vencimento antes de marcar como pago.");
        return;
      }
      const err = validateDataMovimento(dt, "pagamento");
      if (err) {
        showToast(err);
        return;
      }
    } else {
      const dt = d.dataRecebimento || d.vencimento;
      if (!dt) {
        showToast("Informe a data de recebimento em Editar antes de marcar como recebido.");
        return;
      }
      const err = validateDataMovimento(dt, "recebimento");
      if (err) {
        showToast(err);
        return;
      }
    }
  }
  const pagoCol =
    kind === "receita" ? d.idx.pago : despColIdx(d.idx, "pago");
  const data = [{ range: sheetRange(sheet, `${colLetter(pagoCol)}${row}`), values: [[next]] }];
  if (next && kind === "receita" && !d.realizado && d.previsto) {
    const realCol = d.idx.realizado;
    data.push({ range: sheetRange(sheet, `${colLetter(realCol)}${row}`), values: [[d.previsto]] });
  }
  if (kind === "despesa" || kind === "alasca" || kind === "gastoviagem") {
    const pgtoCol = despColIdx(d.idx, "dataPagamento");
    if (next) {
      const pgto = despesaDataPagamento(d);
      if (pgto) {
        data.push({
          range: sheetRange(sheet, `${colLetter(pgtoCol)}${row}`),
          values: [[isoToBR(pgto)]],
        });
      }
    } else {
      data.push({ range: sheetRange(sheet, `${colLetter(pgtoCol)}${row}`), values: [[""]] });
    }
  }
  if (kind === "receita" && !next && d.idx.dataRecebimento != null) {
    data.push({
      range: sheetRange(sheet, `${colLetter(d.idx.dataRecebimento)}${row}`),
      values: [[""]],
    });
  }
  try {
    await api("/values:batchUpdate?valueInputOption=USER_ENTERED", {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    });
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
}

async function getSheetIdByTitle(title, cacheKey) {
  if (state[cacheKey] != null) return state[cacheKey];
  const data = await api("?fields=sheets(properties(sheetId,title))");
  const sheet = (data.sheets || []).find((s) => s.properties?.title === title);
  if (!sheet) throw new Error(`Aba ${title} não encontrada na planilha.`);
  state[cacheKey] = sheet.properties.sheetId;
  return state[cacheKey];
}

async function getDespesasSheetId() {
  return getSheetIdByTitle("Despesas", "_despSheetId");
}

async function getAlaskaSheetId() {
  return getSheetIdByTitle("Alasca", "_alaskaSheetId");
}

async function getViagensSheetId() {
  return getSheetIdByTitle(VIAGENS_SHEET, "_viagensSheetId");
}

async function getGastosViagemSheetId() {
  return getSheetIdByTitle(GASTOS_VIAGEM_SHEET, "_gastosViagemSheetId");
}

function openDeleteConfirm(row) {
  const kind =
    state.sheetKind === "alasca"
      ? "alasca"
      : state.sheetKind === "gastoviagem"
        ? "gastoviagem"
        : "despesa";
  const list =
    kind === "alasca"
      ? state.alaskaDespesas
      : kind === "gastoviagem"
        ? state.gastosViagem
        : state.despesas;
  const d = list.find((x) => x.sheetRow === row);
  if (!d) return;
  state.deleteConfirm = { row, kind, descricao: d.descricao || "(sem descrição)" };
  render();
}

function closeDeleteConfirm() {
  state.deleteConfirm = null;
  render();
}

async function deleteExpense(row, kind = "despesa") {
  const sheetId =
    kind === "alasca"
      ? await getAlaskaSheetId()
      : kind === "gastoviagem"
        ? await getGastosViagemSheetId()
        : await getDespesasSheetId();
  state.loading = true;
  state.deleteConfirm = null;
  state.sheetOpen = false;
  render();
  try {
    await api(":batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: "ROWS",
                startIndex: row - 1,
                endIndex: row,
              },
            },
          },
        ],
      }),
    });
    showToast("Lançamento excluído.");
    await refresh();
  } catch (err) {
    state.loading = false;
    showToast(err.message);
    render();
  }
}

function showToast(msg, ms = 2400) {
  state.toast = msg;
  render();
  setTimeout(() => {
    state.toast = "";
    render();
  }, ms);
}

function syncPainelPeriodFromDom() {
  const de = document.getElementById("painelDe");
  const ate = document.getElementById("painelAte");
  if (de) state.painelDe = de.value;
  if (ate) state.painelAte = ate.value;
  savePainelPeriodToStore();
}

function setGrupoFiltro(val) {
  state.grupoFiltro = val || GRUPO_DESPESAS;
  render();
}

function goFullscreenApp() {
  enterFullscreen()
    .then(() => showToast("Tela cheia ativada."))
    .catch(() => showToast("Tela cheia indisponível neste navegador."));
}

async function doConnect() {
  const err = document.getElementById("setupErr");
  applyStoredConfig();
  if (err) err.textContent = "";
  state.error = "";
  state.loading = true;
  render();
  try {
    await ensureSession();
    await refresh();
  } catch (e) {
    state.error = e.message;
    state.token = null;
    render();
  } finally {
    state.loading = false;
    render();
  }
}

function syncCatFormFromDom() {
  const $ = (id) => document.getElementById(id);
  if ($("fCatNome")) state.categoriaForm.nome = $("fCatNome").value;
  if ($("fCatLimite")) state.categoriaForm.limite = $("fCatLimite").value;
  if ($("fCatVinculo")) state.categoriaForm.vinculo = $("fCatVinculo").value;
}

function syncViagemFormFromDom() {
  const $ = (id) => document.getElementById(id);
  if ($("fViagemNome")) state.viagemCadastroForm.nome = $("fViagemNome").value;
  if ($("fViagemIni")) state.viagemCadastroForm.inicio = $("fViagemIni").value;
  if ($("fViagemFim")) state.viagemCadastroForm.fim = $("fViagemFim").value;
  if ($("fViagemPrev")) state.viagemCadastroForm.previsto = $("fViagemPrev").value;
  if ($("fViagemAtiva")) state.viagemCadastroForm.ativa = $("fViagemAtiva").checked;
}

function doPagoSwitch() {
  readFormFromDom();
  const next = !state.form.pago;
  if (next) {
    const kind =
      state.sheetKind === "receita" ? "receita" : resolveExpenseKind(state.sheetKind);
    const trial = { ...state.form, pago: true };
    const err = validatePagoRecebido(trial, kind);
    if (err) {
      showToast(err);
      return;
    }
  }
  state.form.pago = next;
  if (
    state.form.pago &&
    (state.sheetKind === "despesa" || state.sheetKind === "alasca" || state.sheetKind === "gastoviagem")
  ) {
    syncDespesaDatasPago(state.form);
  }
  render();
}

function bindFormInputs() {
  if (window.__financasInputsBound) return;
  window.__financasInputsBound = true;
  document.addEventListener(
    "input",
    (e) => {
      if (e.target.id !== "q") return;
      state.query = e.target.value;
      render();
    },
    true
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.target.id !== "q" || e.key !== "Enter") return;
      e.preventDefault();
      updateSearchHit();
      if (state.searchHitRow) scrollToSearchHit();
      else {
        const q = state.query.trim();
        if (isValueQuery(q)) showToast(`Nenhum lançamento com valor ≥ ${brl(num(q))}`);
        else if (parseQueryDate(q)) showToast(`Nenhum lançamento com vencimento ≥ ${q}`);
        else showToast("Nenhum lançamento encontrado na descrição, categoria ou viagem.");
      }
    },
    true
  );
  document.addEventListener(
    "change",
    (e) => {
      if (e.target.id === "painelDe" || e.target.id === "painelAte") {
        if (e.target.id === "painelDe") state.painelDe = e.target.value || "";
        else state.painelAte = e.target.value || "";
        savePainelPeriodToStore();
        render();
        return;
      }
      if (e.target.id === "painelGrupoFiltro" || e.target.id === "listaGrupoFiltro") {
        setGrupoFiltro(e.target.value);
        return;
      }
      if (e.target.id === "fAlocacaoGrupo") {
        readFormFromDom();
        state.sheetKind = grupoAlocacaoToKind(state.form.alocacaoGrupo);
        render();
        return;
      }
      if (e.target.id === "chkSomenteRecorrentes") {
        state.somenteRecorrentes = !!e.target.checked;
        savePainelPeriodToStore();
        render();
      }
    },
    true
  );
}

function bindRootActions() {
  if (window.__financasActionsBound) return;
  window.__financasActionsBound = true;
  const onRootTap = (e) => {
    const refreshBtn = e.target.closest("[data-refresh], #btnReload, #btnReloadCat, #btnPainelPeriod");
    if (refreshBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (state.tab === "painel" || document.getElementById("painelDe")) {
        syncPainelPeriodFromDom();
      } else {
        loadPainelPeriodFromStore();
      }
      refresh();
      return;
    }
    if (e.target.closest("#btnConnect")) {
      e.preventDefault();
      doConnect();
      return;
    }
    if (e.target.closest("#btn-fullscreen, #btn-fullscreen-bar")) {
      e.preventDefault();
      goFullscreenApp();
      return;
    }
    if (e.target.closest("#btn-dismiss-install")) {
      e.preventDefault();
      localStorage.setItem(INSTALL_HINT_KEY, "1");
      document.getElementById("install-hint")?.remove();
      return;
    }
    if (e.target.closest("#btnOrcamento")) {
      e.preventDefault();
      state.tab = "categorias";
      state.orcamentoOpen = false;
      state.sheetOpen = false;
      state.categoriaSheetOpen = false;
      render();
      return;
    }
    if (e.target.closest("#btnNovaCategoria")) {
      e.preventDefault();
      openNewCategoria();
      return;
    }
    if (e.target.closest("#closeCatSheet")) {
      e.preventDefault();
      state.categoriaSheetOpen = false;
      render();
      return;
    }
    if (e.target.closest("#saveCatBtn")) {
      e.preventDefault();
      syncCatFormFromDom();
      saveCategoriaSheet();
      return;
    }
    if (e.target.closest("#closeOrcamento")) {
      e.preventDefault();
      state.orcamentoOpen = false;
      render();
      return;
    }
    if (e.target.closest("#btnNovaViagem")) {
      e.preventDefault();
      openNewViagem();
      return;
    }
    if (e.target.closest("#closeViagemSheet")) {
      e.preventDefault();
      state.viagemSheetOpen = false;
      state.viagemDeleteConfirm = null;
      render();
      return;
    }
    if (e.target.closest("#btnDeleteViagem")) {
      e.preventDefault();
      e.stopPropagation();
      openViagemDeleteConfirm();
      return;
    }
    if (e.target.closest("#viagemDeleteNo")) {
      e.preventDefault();
      closeViagemDeleteConfirm();
      return;
    }
    if (e.target.closest("#viagemDeleteYes")) {
      e.preventDefault();
      if (state.viagemDeleteConfirm?.row) deleteViagemRow(state.viagemDeleteConfirm.row);
      return;
    }
    const despesasAllBtn = e.target.closest("[data-despesas-todas-datas]");
    if (despesasAllBtn) {
      e.preventDefault();
      state.despesasShowAll = !state.despesasShowAll;
      render();
      return;
    }
    if (e.target.closest("#saveViagemBtn")) {
      e.preventDefault();
      syncViagemFormFromDom();
      saveViagemCadastro();
      return;
    }
    if (e.target.closest("#moreBtn")) {
      e.preventDefault();
      readFormFromDom();
      state.moreOpen = !state.moreOpen;
      render();
      return;
    }
    if (e.target.closest("#pagoSwitch")) {
      e.preventDefault();
      doPagoSwitch();
      return;
    }
    const saveDesp = e.target.closest("#saveBtn");
    if (saveDesp) {
      e.preventDefault();
      saveSheet();
      return;
    }
    const fabBtn = e.target.closest("#fab, #fabRec");
    if (fabBtn) {
      e.preventDefault();
      if (fabBtn.id === "fabRec") openNew("receita");
      else openNew("despesa");
      return;
    }
    const closeDesp = e.target.closest("#closeSheet");
    if (closeDesp) {
      e.preventDefault();
      state.sheetOpen = false;
      render();
      return;
    }
    const sortBtn = e.target.closest("[data-sort]");
    if (sortBtn) {
      e.preventDefault();
      state.despSort = sortBtn.dataset.sort;
      render();
      return;
    }
    const pieCatBtn = e.target.closest("[data-pie-cat]");
    if (pieCatBtn) {
      e.preventDefault();
      state.catFilter = pieCatBtn.dataset.pieCat || "";
      state.filtro = "todas";
      state.query = "";
      state.searchHitRow = null;
      state.searchHitKind = null;
      state.tab = "despesas";
      state.sheetOpen = false;
      render();
      return;
    }
    const viagemRowBtn = e.target.closest("[data-viagem-row]");
    if (viagemRowBtn) {
      e.preventDefault();
      openViagemEdit(Number(viagemRowBtn.dataset.viagemRow));
      return;
    }
    const clearCatBtn = e.target.closest("[data-clear-cat]");
    if (clearCatBtn) {
      e.preventDefault();
      state.catFilter = "";
      render();
      return;
    }
    const filtroBtn = e.target.closest("[data-filtro]");
    if (filtroBtn) {
      e.preventDefault();
      state.filtro = filtroBtn.dataset.filtro;
      if (filtroBtn.dataset.filtro !== "todas") state.catFilter = "";
      render();
      return;
    }
    const fluxDayBtn = e.target.closest("[data-flux-dia]");
    if (fluxDayBtn) {
      e.preventDefault();
      toggleFluxoConsolidacao(fluxDayBtn.dataset.fluxDia);
      return;
    }
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      e.preventDefault();
      if (state.tab === "painel") syncPainelPeriodFromDom();
      else syncPainelPeriodForListTabs();
      state.tab = tabBtn.dataset.tab;
      state.sheetOpen = false;
      state.orcamentoOpen = false;
      state.categoriaSheetOpen = false;
      state.viagemSheetOpen = false;
      state.deleteConfirm = null;
      if (tabBtn.dataset.tab !== "despesas") state.despesasShowAll = false;
      render();
      return;
    }
    const catRowBtn = e.target.closest("[data-cat-row]");
    if (catRowBtn) {
      e.preventDefault();
      openCategoriaEdit(Number(catRowBtn.dataset.catRow));
      return;
    }
    const itemBtn = e.target.closest(".item[data-row]");
    if (
      itemBtn &&
      !e.target.closest("[data-toggle]") &&
      !e.target.closest("[data-toggle-kind]") &&
      !e.target.closest("[data-toggle-rec]")
    ) {
      e.preventDefault();
      openEdit(Number(itemBtn.dataset.row), itemBtn.dataset.kind || "despesa");
      return;
    }
    const toggleKindBtn = e.target.closest("[data-toggle-kind]");
    if (toggleKindBtn) {
      e.preventDefault();
      togglePago(Number(toggleKindBtn.dataset.toggleRow), e, toggleKindBtn.dataset.toggleKind || "despesa");
      return;
    }
    const toggleRec = e.target.closest("[data-toggle-rec]");
    if (toggleRec) {
      e.preventDefault();
      togglePago(Number(toggleRec.dataset.toggleRec), e, "receita");
      return;
    }
    if (e.target.closest("#btnDeleteDesp")) {
      e.preventDefault();
      e.stopPropagation();
      if (state.editingRow) openDeleteConfirm(state.editingRow);
      return;
    }
    if (e.target.closest("#deleteNo")) {
      e.preventDefault();
      closeDeleteConfirm();
      return;
    }
    if (e.target.closest("#deleteYes")) {
      e.preventDefault();
      if (state.deleteConfirm?.row) {
        deleteExpense(state.deleteConfirm.row, state.deleteConfirm.kind || "despesa");
      }
    }
    if (e.target.closest("#recorrenteNextNo")) {
      e.preventDefault();
      closeRecorrenteNextPrompt();
    }
    if (e.target.closest("#recorrenteNextYes")) {
      e.preventDefault();
      void saveRecurringNextMonth();
    }
  };
  document.addEventListener("click", onRootTap, true);
}

function bind() {
  bindRootActions();
  bindFormInputs();
}

async function boot() {
  await syncPlanilhaFromPublisher();
  applyStoredConfig();
  if (state._planilhaMigrated) {
    showToast("App atualizado para a planilha definida em planilha.json.");
    state._planilhaMigrated = false;
  }
  render();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => reg.unregister().catch(() => {}));
      })
      .finally(() => {
        navigator.serviceWorker
          .register(`./sw.js?v=${APP_VERSION}`)
          .then((reg) => reg.update())
          .catch(() => {});
      });
  }
  try {
    await ensureSession();
    await refresh();
  } catch (e) {
    state.error = e.message;
    state.token = null;
  } finally {
    state.booting = false;
    render();
  }
}

boot();
