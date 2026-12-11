// Lê o relatório de pedidos de afiliado do TikTok Shop (CSV ou XLSX) e resume as vendas.
// As colunas são reconhecidas pelo nome (português ou inglês), porque o formato do relatório muda.
import { inflateRawSync } from "node:zlib";

// ---------- XLSX sem dependência: um .xlsx é um zip com XML dentro ----------
function unzip(buf) {
  const arquivos = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Planilha .xlsx inválida.");
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    const metodo = buf.readUInt16LE(p + 10), tam = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28), le = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const nome = buf.toString("utf8", p + 46, p + 46 + ln);
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28);
    const dados = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + tam);
    arquivos[nome] = () => (metodo === 0 ? dados : inflateRawSync(dados));
    p += 46 + ln + le + lc;
  }
  return arquivos;
}
const desescapar = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, "&");
function colunaIdx(ref) { let n = 0; for (const c of ref.replace(/\d+/g, "")) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; }

export function lerXlsx(buf) {
  const z = unzip(buf);
  const comp = [];
  if (z["xl/sharedStrings.xml"]) {
    const xml = z["xl/sharedStrings.xml"]().toString("utf8");
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) comp.push(desescapar((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  }
  const folha = Object.keys(z).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!folha) throw new Error("A planilha não tem nenhuma aba.");
  const xml = z[folha]().toString("utf8");
  const linhas = [];
  for (const row of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []) {
    const lin = [];
    for (const c of row.match(/<c [^>]*?(\/>|>[\s\S]*?<\/c>)/g) || []) {
      const ref = (c.match(/ r="([A-Z]+\d+)"/) || [])[1];
      const tipo = (c.match(/ t="(\w+)"/) || [])[1];
      let v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (tipo === "inlineStr") v = (c.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
      if (v == null) v = "";
      v = tipo === "s" ? comp[Number(v)] ?? "" : desescapar(v);
      lin[ref ? colunaIdx(ref) : lin.length] = v;
    }
    linhas.push(Array.from(lin, (x) => x ?? ""));
  }
  return linhas;
}

export function lerCsv(texto) {
  texto = texto.replace(/^﻿/, "");
  const primeira = texto.split(/\r?\n/, 1)[0];
  const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ";" : (primeira.includes("\t") ? "\t" : ",");
  const linhas = [];
  let lin = [], campo = "", aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { lin.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      lin.push(campo); campo = "";
      if (lin.some((x) => x !== "")) linhas.push(lin);
      lin = [];
    } else campo += c;
  }
  lin.push(campo);
  if (lin.some((x) => x !== "")) linhas.push(lin);
  return linhas;
}

// Em ordem de preferência: a primeira expressão que achar coluna livre ganha.
const COLUNAS = {
  pedido: [/id do pedido|n[uú]mero do pedido|order ?id|order ?no|order number/i, /pedido|order/i],
  data: [/data d[oa] (pedido|cria|compra)|hora d[oa] pedido|order (create|creation|created|placed)/i, /data|date|time/i],
  produto: [/nome do produto|product ?name/i, /produto|product|item/i],
  qtd: [/quantidade|qty|quantity|unidades/i],
  valor: [/gmv/i, /valor (do pedido|total|bruto|da venda)|total|receita|revenue|amount/i, /pre[cç]o|price/i],
  comissao: [/comiss[aã]o (real|efetiva|paga|liquidada)|actual commission|settled commission/i, /comiss|commission|ganhos?|earnings?/i],
  status: [/status|situa[cç][aã]o/i],
  conteudo: [/id do (v[ií]deo|conte[uú]do)|content ?id|video ?id/i, /v[ií]deo|conte[uú]do|origem|source/i],
};

function numero(v) {
  if (typeof v === "number") return v;
  let s = String(v ?? "").replace(/[^\d,.\-]/g, "");
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function dataISO(v) {
  const s = String(v ?? "").trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return d.toISOString().slice(0, 10); }
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s.slice(0, 10) || null;
}

// Converte as linhas da planilha em pedidos. Acha a linha de cabeçalho (a primeira que tem "pedido"/"order").
export function interpretar(linhas) {
  let ic = linhas.findIndex((l) => l.some((c) => COLUNAS.pedido.some((re) => re.test(String(c)))));
  if (ic < 0) ic = 0;
  const cab = linhas[ic].map((c) => String(c).trim());
  const mapa = {};
  for (const [campo, lista] of Object.entries(COLUNAS)) {
    const usados = new Set(Object.values(mapa));
    for (const re of lista) {
      const i = cab.findIndex((c, k) => !usados.has(k) && re.test(c));
      if (i >= 0) { mapa[campo] = i; break; }
    }
  }
  if (mapa.pedido == null) throw new Error(`Não achei a coluna do número do pedido. Colunas: ${cab.join(" | ").slice(0, 300)}`);
  const pedidos = [];
  for (const l of linhas.slice(ic + 1)) {
    const id = String(l[mapa.pedido] ?? "").trim();
    if (!id) continue;
    pedidos.push({
      pedido: id,
      data: mapa.data != null ? dataISO(l[mapa.data]) : null,
      produto: mapa.produto != null ? String(l[mapa.produto] ?? "").trim() : "",
      qtd: mapa.qtd != null ? numero(l[mapa.qtd]) || 1 : 1,
      valor: mapa.valor != null ? numero(l[mapa.valor]) : 0,
      comissao: mapa.comissao != null ? numero(l[mapa.comissao]) : 0,
      status: mapa.status != null ? String(l[mapa.status] ?? "").trim() : "",
      conteudo: mapa.conteudo != null ? String(l[mapa.conteudo] ?? "").trim() : "",
    });
  }
  return { pedidos, colunas: Object.fromEntries(Object.entries(mapa).map(([k, i]) => [k, cab[i]])) };
}

export function lerRelatorio(nome, buf) {
  const linhas = /\.xlsx$/i.test(nome) ? lerXlsx(buf) : lerCsv(buf.toString("utf8"));
  return interpretar(linhas);
}

const cancelado = (s) => /cancel|reembols|refund|devolv|return/i.test(s || "");

export function resumir(pedidos, dias = null) {
  let lista = pedidos;
  if (dias) {
    const corte = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
    lista = lista.filter((p) => !p.data || p.data >= corte);
  }
  const validos = lista.filter((p) => !cancelado(p.status));
  const soma = (l, k) => +l.reduce((a, p) => a + (p[k] || 0), 0).toFixed(2);
  const agrupar = (chave) => {
    const g = {};
    for (const p of validos) {
      const k = p[chave] || "(sem informação)";
      g[k] ??= { nome: k, pedidos: 0, unidades: 0, valor: 0, comissao: 0 };
      g[k].pedidos++; g[k].unidades += p.qtd || 1; g[k].valor += p.valor || 0; g[k].comissao += p.comissao || 0;
    }
    return Object.values(g).map((x) => ({ ...x, valor: +x.valor.toFixed(2), comissao: +x.comissao.toFixed(2) })).sort((a, b) => b.comissao - a.comissao || b.valor - a.valor);
  };
  return {
    pedidos: validos.length,
    cancelados: lista.length - validos.length,
    unidades: validos.reduce((a, p) => a + (p.qtd || 1), 0),
    valor: soma(validos, "valor"),
    comissao: soma(validos, "comissao"),
    porProduto: agrupar("produto"),
    porDia: agrupar("data").sort((a, b) => String(a.nome).localeCompare(String(b.nome))),
    porConteudo: agrupar("conteudo"),
  };
}
