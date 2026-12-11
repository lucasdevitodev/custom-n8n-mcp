// O coração do estúdio TikTok Shop: cortes, vídeos (combinações), produtos, vendas e avisos.
// Tudo fica em arquivos JSON na pasta dados/. Nada é publicado: você baixa e posta à mão.
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { lerJSON, gravarJSON } from "./util.mjs";
import { sondar, miniatura, medirSom, transcrever } from "./midia.mjs";
import { conferirTexto, sugerirFuncao, FUNCOES } from "./regras.mjs";
import { montar } from "./montar.mjs";
import { lerRelatorio, resumir } from "./vendas.mjs";

const EXT_VIDEO = /\.(mp4|mov|m4v)$/i;
const EXT_VENDAS = /\.(csv|xlsx)$/i;
export const STATUS = {
  ideia: "Ideia (aprovar?)",
  fila: "Na fila de montagem",
  montando: "Montando",
  aprovar: "Para aprovar",
  ajuste: "Ajuste pedido",
  pronto: "Pronto pra postar",
  postado: "Postado",
  descartado: "Descartado",
};
const erro = (msg, status = 400) => Object.assign(new Error(msg), { status });
const agora = () => new Date().toISOString();

export class Estudio {
  constructor(P) {
    this.P = P;
    this.arq = (n) => path.join(P.dados, `${n}.json`);
    this.trava = Promise.resolve();
    this.lendo = null;      // corte sendo lido agora
    this.montando = null;   // vídeo sendo montado agora
    this.progresso = null;
    this.tamanhos = new Map(); // pra esperar o arquivo terminar de baixar do Drive
  }

  // Uma gravação por vez: a tela, o Claude e os vigias nunca se atropelam.
  emFila(fn) {
    const p = this.trava.then(fn, fn);
    this.trava = p.catch(() => {});
    return p;
  }

  async config() {
    return { pastaDrive: "", intervaloSeg: 60, montarSozinho: true, umPorVez: true, groq: "", whisperModelo: "", ...(await lerJSON(this.arq("config"), {})) };
  }
  async salvarConfig(m) {
    return this.emFila(async () => {
      const c = await this.config();
      for (const k of ["pastaDrive", "intervaloSeg", "montarSozinho", "umPorVez", "groq", "whisperModelo"]) if (k in m) c[k] = m[k];
      if (c.pastaDrive && !existsSync(c.pastaDrive)) throw erro("Essa pasta não existe neste computador. Confira o caminho da pasta do Google Drive.");
      c.intervaloSeg = Math.max(15, Number(c.intervaloSeg) || 60);
      await gravarJSON(this.arq("config"), c);
      return this.configPublica(c);
    });
  }
  configPublica(c) { return { ...c, groq: c.groq ? "••••" : "" }; }

  async ler(n, padrao) { return lerJSON(this.arq(n), padrao); }
  async cortes() { return (await this.ler("cortes", { cortes: [] })).cortes; }
  async videos() { return (await this.ler("videos", { videos: [] })).videos; }
  async produtos() { return (await this.ler("produtos", { produtos: [] })).produtos; }

  // ---------- avisos ----------
  async avisar(texto, tipo = "info", ref = null) {
    return this.emFila(async () => {
      const l = await this.ler("avisos", { avisos: [] });
      l.avisos.unshift({ id: crypto.randomBytes(4).toString("hex"), quando: agora(), texto, tipo, ref, lido: false });
      l.avisos = l.avisos.slice(0, 200);
      await gravarJSON(this.arq("avisos"), l);
    });
  }
  async marcarAvisosLidos() {
    return this.emFila(async () => {
      const l = await this.ler("avisos", { avisos: [] });
      l.avisos.forEach((a) => { a.lido = true; });
      await gravarJSON(this.arq("avisos"), l);
      return { ok: true };
    });
  }

  // ---------- vigia da pasta do Drive ----------
  async pastasDeCortes() {
    const c = await this.config();
    return [c.pastaDrive, this.P.entrada].filter(Boolean);
  }

  async listarArquivos(dir, fundo = 0) {
    const out = [];
    let itens = [];
    try { itens = await fs.readdir(dir, { withFileTypes: true }); } catch { return out; }
    for (const it of itens) {
      if (it.name.startsWith(".") || it.name.startsWith("~") || /\.(tmp|part|crdownload)$/i.test(it.name)) continue;
      const p = path.join(dir, it.name);
      if (it.isDirectory() && fundo < 3 && !/^(processados|enviados)$/i.test(it.name)) out.push(...(await this.listarArquivos(p, fundo + 1)));
      else if (it.isFile() && EXT_VIDEO.test(it.name)) out.push(p);
    }
    return out;
  }

  // Procura vídeos novos. Um arquivo só entra quando o tamanho parou de mudar (terminou de baixar do Drive).
  async varrer() {
    const arquivos = [];
    for (const d of await this.pastasDeCortes()) arquivos.push(...(await this.listarArquivos(d)));
    const conhecidos = new Set((await this.cortes()).map((c) => c.arquivo));
    const novos = [];
    for (const a of arquivos) {
      if (conhecidos.has(a)) continue;
      let st; try { st = await fs.stat(a); } catch { continue; }
      const antes = this.tamanhos.get(a);
      this.tamanhos.set(a, st.size);
      if (st.size > 0 && antes === st.size) novos.push({ arquivo: a, tamanho: st.size, mtime: st.mtimeMs });
    }
    if (!novos.length) return { novos: 0 };
    for (const n of novos) { try { n.gravadoEm = (await sondar(n.arquivo)).gravadoEm; } catch {} }
    novos.sort((a, b) => String(a.gravadoEm || a.mtime).localeCompare(String(b.gravadoEm || b.mtime)) || a.arquivo.localeCompare(b.arquivo));
    const ids = await this.emFila(async () => {
      const l = await this.ler("cortes", { cortes: [] });
      const ja = new Set(l.cortes.map((c) => c.arquivo));
      let maior = l.cortes.reduce((m, c) => Math.max(m, Number(c.id.slice(1)) || 0), 0);
      const criados = [];
      for (const n of novos) {
        if (ja.has(n.arquivo)) continue;
        const id = `C${String(++maior).padStart(2, "0")}`;
        l.cortes.push({ id, arquivo: n.arquivo, nome: path.basename(n.arquivo), tamanho: n.tamanho, gravadoEm: n.gravadoEm || null, status: "novo", encontradoEm: agora(), funcao: null, funcaoPor: null, produto: null, nota: "" });
        criados.push(id);
      }
      await gravarJSON(this.arq("cortes"), l);
      await this.resolverPartes();
      return criados;
    });
    if (ids.length) await this.avisar(ids.length > 1 ? `${ids.length} cortes novos chegaram (${ids.length > 12 ? `${ids[0]} a ${ids.at(-1)}` : ids.join(", ")}). Lendo agora.` : `1 corte novo chegou (${ids[0]}). Lendo agora.`, "novo");
    return { novos: ids.length, ids };
  }

  async atualizarCorte(id, fn) {
    return this.emFila(async () => {
      const l = await this.ler("cortes", { cortes: [] });
      const c = l.cortes.find((x) => x.id === id);
      if (!c) throw erro("Corte não encontrado.", 404);
      await fn(c);
      await gravarJSON(this.arq("cortes"), l);
      return c;
    });
  }

  // "Ler" um corte: informações, miniatura, chiado, fala, regras e função sugerida.
  async lerProximo() {
    if (this.lendo) return null;
    const c = (await this.cortes()).find((x) => x.status === "novo");
    if (!c) return null;
    this.lendo = c.id;
    try {
      await this.atualizarCorte(c.id, (x) => { x.status = "lendo"; });
      const info = await sondar(c.arquivo);
      const mini = path.join(this.P.miniaturas, `${c.id}.jpg`);
      await miniatura(c.arquivo, mini, info).catch(() => {});
      const som = await medirSom(c.arquivo);
      let texto = "", via = null, aviso = null;
      try { ({ texto, via } = await transcrever(c.arquivo, await this.config())); } catch (e) { aviso = e.message; }
      await this.atualizarCorte(c.id, (x) => {
        Object.assign(x, {
          status: "lido", lidoEm: agora(), dur: +info.dur.toFixed(2), w: info.w, h: info.h, fps: +info.fps.toFixed(2), hdr: info.hdr,
          chiadoDb: som.chiadoDb, silencios: som.silencios, texto, via, avisoLeitura: aviso,
          alertas: conferirTexto(texto),
        });
        if (!x.funcaoPor || x.funcaoPor === "auto") { x.funcao = sugerirFuncao(texto, info.dur); x.funcaoPor = "auto"; }
      });
      const resto = (await this.cortes()).filter((x) => x.status === "novo").length;
      if (!resto) {
        const recem = (await this.cortes()).filter((x) => x.lidoEm && Date.now() - Date.parse(x.lidoEm) < 6 * 3600e3 && !x.avisado);
        if (recem.length) {
          await this.emFila(async () => {
            const l = await this.ler("cortes", { cortes: [] });
            for (const x of l.cortes) if (recem.some((r) => r.id === x.id)) x.avisado = true;
            await gravarJSON(this.arq("cortes"), l);
          });
          await this.avisar(`Li ${recem.length} corte${recem.length > 1 ? "s" : ""} novo${recem.length > 1 ? "s" : ""}: ${recem.map((r) => r.id).join(", ")}. Peça ao Claude: “analisa meus cortes novos”.`, "lido");
        }
      }
    } catch (e) {
      await this.atualizarCorte(c.id, (x) => { x.status = "erro"; x.erro = e.message; }).catch(() => {});
    } finally {
      this.lendo = null;
    }
    return c.id;
  }

  async editarCorte(id, m) {
    return this.atualizarCorte(id, (c) => {
      if ("funcao" in m) { if (m.funcao && !FUNCOES.includes(m.funcao)) throw erro(`Função inválida. Use: ${FUNCOES.join(", ")}`); c.funcao = m.funcao; c.funcaoPor = m.por || "voce"; }
      if ("produto" in m) c.produto = m.produto || null;
      if ("nota" in m) c.nota = String(m.nota || "").slice(0, 1000);
      if ("alertasClaude" in m) c.alertasClaude = m.alertasClaude;
      if (m.reler) { c.status = "novo"; }
    });
  }

  // ---------- vídeos (combinações de cortes) ----------
  async resolverPartes() {
    // partes que vieram com o nome do arquivo (ideias importadas antes do corte chegar) ganham o id do corte
    const cortes = await this.cortes();
    const porNome = new Map(cortes.map((c) => [c.nome, c.id]));
    const l = await this.ler("videos", { videos: [] });
    let mudou = false;
    for (const v of l.videos) for (const p of v.partes) if (!p.corte && p.nome && porNome.has(p.nome)) { p.corte = porNome.get(p.nome); mudou = true; }
    if (mudou) await gravarJSON(this.arq("videos"), l);
  }

  normalizarPartes(partes, cortes) {
    if (!Array.isArray(partes) || !partes.length) throw erro("Escolha pelo menos um corte.");
    return partes.map((p) => {
      if (typeof p === "string") { const [corte, de, ate] = p.split(":"); p = { corte, de: de === undefined ? undefined : Number(de), ate: ate === undefined ? undefined : Number(ate) }; }
      const c = p.corte ? cortes.find((x) => x.id === p.corte) : cortes.find((x) => x.nome === p.nome);
      if (!c && !p.nome) throw erro(`Corte ${p.corte} não existe.`);
      const out = { corte: c?.id || null, nome: c?.nome || p.nome };
      if (Number.isFinite(Number(p.de)) && p.de !== null && p.de !== "") out.de = Number(p.de);
      if (Number.isFinite(Number(p.ate)) && p.ate !== null && p.ate !== "") out.ate = Number(p.ate);
      if (out.de != null && out.ate != null && out.ate <= out.de) throw erro(`No ${out.corte}, o fim tem que ser depois do início.`);
      return out;
    });
  }

  async criarVideo(b, origem = "voce") {
    return this.emFila(async () => {
      const cortes = await this.cortes();
      const l = await this.ler("videos", { videos: [] });
      const numero = b.numero && !l.videos.some((v) => v.numero === Number(b.numero)) ? Number(b.numero) : l.videos.reduce((m, v) => Math.max(m, v.numero), 0) + 1;
      const v = {
        id: `V${String(numero).padStart(3, "0")}`, numero,
        titulo: String(b.titulo || "").slice(0, 120),
        partes: this.normalizarPartes(b.partes, cortes),
        produto: b.produto || null,
        status: STATUS[b.status] ? b.status : (origem === "voce" ? "fila" : "ideia"),
        descricao: String(b.descricao || ""),
        porque: String(b.porque || ""),
        origem, criadoEm: agora(), pedidos: [], historico: [{ quando: agora(), texto: `Criado por ${origem === "voce" ? "você" : "Claude"}` }],
      };
      l.videos.push(v);
      l.videos.sort((a, b2) => a.numero - b2.numero);
      await gravarJSON(this.arq("videos"), l);
      return v;
    });
  }

  async atualizarVideo(id, fn) {
    return this.emFila(async () => {
      const l = await this.ler("videos", { videos: [] });
      const v = l.videos.find((x) => x.id === id || String(x.numero) === String(id));
      if (!v) throw erro("Vídeo não encontrado.", 404);
      await fn(v, l);
      await gravarJSON(this.arq("videos"), l);
      return v;
    });
  }

  async editarVideo(id, m, por = "voce") {
    const cortes = await this.cortes();
    return this.atualizarVideo(id, (v) => {
      if (v.status === "montando") throw erro("Esse vídeo está sendo montado agora. Espere terminar.", 409);
      const mudouPartes = m.partes && JSON.stringify(this.normalizarPartes(m.partes, cortes)) !== JSON.stringify(v.partes);
      if (m.partes) v.partes = this.normalizarPartes(m.partes, cortes);
      for (const k of ["titulo", "descricao", "produto", "porque"]) if (k in m) v[k] = m[k] == null ? null : String(m[k]);
      if ("linkTikTok" in m) v.linkTikTok = String(m.linkTikTok || "");
      if (mudouPartes && ["aprovar", "pronto", "ajuste"].includes(v.status)) { v.status = "fila"; v.arquivo = null; }
      v.historico.push({ quando: agora(), texto: `${por === "claude" ? "Claude" : "Você"} editou${mudouPartes ? " os cortes" : ""}` });
    });
  }

  async acao(id, acao, b = {}) {
    return this.atualizarVideo(id, async (v) => {
      const h = (t) => v.historico.push({ quando: agora(), texto: t });
      switch (acao) {
        case "aprovar-ideia": if (v.status !== "ideia") throw erro("Essa ideia já foi aprovada."); v.status = "fila"; h("Ideia aprovada: foi pra fila"); break;
        case "montar": if (["montando"].includes(v.status)) throw erro("Já está montando.", 409); v.status = "fila"; v.erro = null; h("Mandado pra fila de montagem"); break;
        case "aprovar": if (v.status !== "aprovar") throw erro("Só dá pra aprovar um vídeo montado."); v.status = "pronto"; v.aprovadoEm = agora(); h("Aprovado: pronto pra postar"); break;
        case "ajuste": {
          const texto = String(b.texto || "").trim();
          if (!texto) throw erro("Escreva o que você quer mudar.");
          v.pedidos.push({ id: crypto.randomBytes(3).toString("hex"), texto, quando: agora(), feito: false });
          v.status = "ajuste"; h(`Ajuste pedido: ${texto}`); break;
        }
        case "ajuste-feito": {
          for (const p of v.pedidos) if (!p.feito) { p.feito = true; p.resposta = String(b.resposta || ""); p.feitoEm = agora(); }
          v.status = b.remontar === false ? "aprovar" : "fila"; h(`Ajuste feito${b.resposta ? `: ${b.resposta}` : ""}`); break;
        }
        case "postado": v.status = "postado"; v.postadoEm = agora(); if (b.link) v.linkTikTok = String(b.link); h("Marcado como postado"); break;
        case "voltar": v.status = v.arquivo ? "aprovar" : "fila"; h("Voltou uma etapa"); break;
        case "descartar": v.status = "descartado"; h("Descartado"); break;
        case "restaurar": v.status = v.arquivo ? "aprovar" : "ideia"; h("Restaurado"); break;
        default: throw erro("Ação desconhecida.");
      }
    });
  }

  // Monta o próximo da fila. Com "um por vez", espera você aprovar o anterior antes de montar outro.
  async montarProximo() {
    if (this.montando) return null;
    const c = await this.config();
    if (!c.montarSozinho) return null;
    const vs = await this.videos();
    if (c.umPorVez && vs.some((v) => v.status === "aprovar")) return null;
    const v = vs.find((x) => x.status === "fila" && x.partes.every((p) => p.corte));
    if (!v) return null;
    return this.montarVideo(v.id);
  }

  async montarVideo(id) {
    if (this.montando) throw erro("Já tem um vídeo montando. Espere terminar.", 409);
    const cortes = await this.cortes();
    const v = (await this.videos()).find((x) => x.id === id);
    if (!v) throw erro("Vídeo não encontrado.", 404);
    const partes = v.partes.map((p) => {
      const c = cortes.find((x) => x.id === p.corte);
      if (!c || !existsSync(c.arquivo)) throw erro(`O arquivo do ${p.corte || p.nome} não está no computador.`);
      return { arquivo: c.arquivo, de: p.de, ate: p.ate };
    });
    this.montando = v.id;
    this.progresso = { video: v.id, etapa: "começando", fracao: 0 };
    await this.atualizarVideo(v.id, (x) => { x.status = "montando"; x.erro = null; });
    try {
      const saida = path.join(this.P.videos, `${v.id}.mp4`);
      const r = await montar(partes, saida, { aoProgresso: (p) => { this.progresso = { video: v.id, ...p }; } });
      await this.atualizarVideo(v.id, (x) => {
        x.status = "aprovar"; x.arquivo = path.basename(r.arquivo); x.dur = r.dur; x.hdr = r.hdr; x.montadoEm = agora(); x.versao = (x.versao || 0) + 1;
        x.historico.push({ quando: agora(), texto: `Montado (${r.dur.toFixed(1)} s)` });
      });
      await this.avisar(`Vídeo #${v.numero} montado: está em “Para aprovar”.`, "montado", v.id);
    } catch (e) {
      await this.atualizarVideo(v.id, (x) => { x.status = "fila"; x.erro = e.message; x.historico.push({ quando: agora(), texto: `Erro ao montar: ${e.message}` }); });
      await this.salvarConfig({ montarSozinho: false }).catch(() => {});
      await this.avisar(`Erro ao montar o vídeo #${v.numero}: ${e.message}. Pausei a montagem automática.`, "erro", v.id);
    } finally {
      this.montando = null; this.progresso = null;
    }
    return v.id;
  }

  // Alertas do vídeo: regras da fala de cada corte + duração, trecho sem fala, som diferente entre cortes, repetição.
  alertasDoVideo(v, cortes, todos) {
    const out = [];
    const vistos = new Set();
    let dur = 0, durCerta = true;
    const chiados = [];
    for (const p of v.partes) {
      const c = cortes.find((x) => x.id === p.corte);
      if (!c) { out.push({ nivel: "alto", regra: `O corte ${p.nome || p.corte} ainda não chegou no computador.` }); continue; }
      if (c.dur == null && p.ate == null) durCerta = false;
      const d = (p.ate ?? c.dur ?? 0) - (p.de ?? 0);
      dur += d;
      if (c.chiadoDb != null) chiados.push(c.chiadoDb);
      if (c.funcao === "sem-fala" && d > 4) out.push({ nivel: "baixo", regra: `${c.id}: ${d.toFixed(1)} s sem fala. Você pediu trechos assim curtos (2–3 s).` });
      for (const a of [...(c.alertas || []), ...(c.alertasClaude || [])]) {
        const k = `${a.regra}`;
        if (vistos.has(k)) continue;
        vistos.add(k);
        out.push({ ...a, corte: c.id });
      }
    }
    if (durCerta && dur && dur < 8) out.push({ nivel: "baixo", regra: `Curto: ${dur.toFixed(1).replace(".", ",")} s.` });
    if (durCerta && dur > 60) out.push({ nivel: "baixo", regra: `Longo: ${dur.toFixed(0)} s.` });
    if (chiados.length > 1 && Math.max(...chiados) - Math.min(...chiados) > 15) out.push({ nivel: "baixo", regra: "O som de fundo muda bastante entre os cortes (um é mais chiado que o outro)." });
    const ini = v.partes[0]?.corte, fim = v.partes.at(-1)?.corte;
    const parecido = todos.find((o) => o.id !== v.id && o.status !== "descartado" && o.partes[0]?.corte === ini && o.partes.at(-1)?.corte === fim);
    if (parecido) out.push({ nivel: "medio", regra: `Mesmo começo e mesmo fim do vídeo #${parecido.numero}: o TikTok pode ver como repetido.` });
    const ordem = { alto: 0, medio: 1, baixo: 2 };
    return { alertas: out.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]), durEstimada: +dur.toFixed(1) };
  }

  async listaVideos() {
    const cortes = await this.cortes();
    const vs = await this.videos();
    const produtos = await this.produtos();
    return vs.map((v) => {
      const prod = produtos.find((p) => p.id === v.produto) || null;
      return { ...v, ...this.alertasDoVideo(v, cortes, vs), produtoNome: prod?.nome || null, descricaoFinal: this.descricaoFinal(v, prod), progresso: this.progresso?.video === v.id ? this.progresso : null };
    });
  }

  descricaoFinal(v, prod) {
    let d = (v.descricao || "").trim();
    if (!d && prod?.descricaoPadrao) d = prod.descricaoPadrao.trim();
    return d;
  }

  // ---------- produtos ----------
  async salvarProduto(b) {
    return this.emFila(async () => {
      const l = await this.ler("produtos", { produtos: [] });
      const id = b.id || String(b.nome || "produto").normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase().replace(/^-|-$/g, "").slice(0, 40);
      let p = l.produtos.find((x) => x.id === id);
      if (!p) { p = { id }; l.produtos.push(p); }
      for (const k of ["nome", "preco", "kit", "promocao", "comoUsar", "naoPode", "descricaoPadrao", "link", "observacoes"]) if (k in b) p[k] = b[k];
      p.atualizadoEm = agora();
      await gravarJSON(this.arq("produtos"), l);
      return p;
    });
  }
  async excluirProduto(id) {
    return this.emFila(async () => {
      const l = await this.ler("produtos", { produtos: [] });
      l.produtos = l.produtos.filter((p) => p.id !== id);
      await gravarJSON(this.arq("produtos"), l);
      return { ok: true };
    });
  }

  // ---------- vendas ----------
  async importarVendas(nome, buf) {
    const { pedidos, colunas } = lerRelatorio(nome, buf);
    const r = await this.emFila(async () => {
      const l = await this.ler("vendas", { pedidos: [], importacoes: [] });
      const chave = (p) => `${p.pedido}|${p.produto}`;
      const mapa = new Map(l.pedidos.map((p) => [chave(p), p]));
      let novos = 0;
      for (const p of pedidos) { if (!mapa.has(chave(p))) novos++; mapa.set(chave(p), p); }
      l.pedidos = [...mapa.values()];
      l.importacoes.unshift({ quando: agora(), arquivo: nome, linhas: pedidos.length, novos, colunas });
      await gravarJSON(this.arq("vendas"), l);
      return { linhas: pedidos.length, novos, colunas };
    });
    await this.avisar(`Relatório de vendas lido (${nome}): ${r.linhas} linhas, ${r.novos} pedidos novos.`, "vendas");
    return r;
  }
  async vigiarVendas() {
    let itens = [];
    try { itens = await fs.readdir(this.P.vendasEntrada); } catch { return; }
    for (const n of itens) {
      if (!EXT_VENDAS.test(n)) continue;
      const a = path.join(this.P.vendasEntrada, n);
      const st = await fs.stat(a);
      const antes = this.tamanhos.get(a);
      this.tamanhos.set(a, st.size);
      if (antes !== st.size) continue;
      try {
        await this.importarVendas(n, await fs.readFile(a));
        await fs.mkdir(path.join(this.P.vendasEntrada, "processados"), { recursive: true });
        await fs.rename(a, path.join(this.P.vendasEntrada, "processados", `${Date.now()}-${n}`));
      } catch (e) {
        await fs.mkdir(path.join(this.P.vendasEntrada, "com-erro"), { recursive: true });
        await fs.rename(a, path.join(this.P.vendasEntrada, "com-erro", n)).catch(() => {});
        await this.avisar(`Não consegui ler o relatório ${n}: ${e.message}`, "erro");
      }
    }
  }
  async vendas(dias) {
    const l = await this.ler("vendas", { pedidos: [], importacoes: [] });
    const d = Number(dias) || null;
    return { ...resumir(l.pedidos, d), dias: d, importacoes: l.importacoes.slice(0, 10), total: l.pedidos.length };
  }

  // Se o estúdio foi fechado no meio de uma leitura ou montagem, retoma do começo.
  async recuperar() {
    return this.emFila(async () => {
      const c = await this.ler("cortes", { cortes: [] });
      let m1 = false;
      for (const x of c.cortes) if (x.status === "lendo") { x.status = "novo"; m1 = true; }
      if (m1) await gravarJSON(this.arq("cortes"), c);
      const v = await this.ler("videos", { videos: [] });
      let m2 = false;
      for (const x of v.videos) if (x.status === "montando") { x.status = "fila"; m2 = true; }
      if (m2) await gravarJSON(this.arq("videos"), v);
      for (const f of await fs.readdir(this.P.videos).catch(() => [])) if (f.endsWith(".parcial.mp4")) await fs.rm(path.join(this.P.videos, f), { force: true });
    });
  }

  // ---------- visão geral ----------
  async estado() {
    const cortes = await this.cortes();
    const vs = await this.videos();
    const conta = (s) => vs.filter((v) => v.status === s).length;
    const avisos = (await this.ler("avisos", { avisos: [] })).avisos;
    const c = await this.config();
    return {
      config: this.configPublica(c),
      cortes: { total: cortes.length, novos: cortes.filter((x) => ["novo", "lendo"].includes(x.status)).length, erro: cortes.filter((x) => x.status === "erro").length, semAnaliseClaude: cortes.filter((x) => x.status === "lido" && x.funcaoPor === "auto").length },
      videos: Object.fromEntries(Object.keys(STATUS).map((s) => [s, conta(s)])),
      ajustesPendentes: vs.filter((v) => v.status === "ajuste").map((v) => ({ id: v.id, numero: v.numero, pedidos: v.pedidos.filter((p) => !p.feito) })),
      lendo: this.lendo, montando: this.montando, progresso: this.progresso,
      avisos: avisos.slice(0, 30), avisosNaoLidos: avisos.filter((a) => !a.lido).length,
      pastas: { drive: c.pastaDrive || null, entrada: this.P.entrada, vendas: this.P.vendasEntrada, videos: this.P.videos },
    };
  }

  // Importa ideias prontas (produtos, funções dos cortes e combinações) de um JSON. Usado pelo Claude.
  async importarIdeias(j) {
    let produtos = 0, cortesMarcados = 0, videos = 0;
    for (const p of j.produtos || []) { await this.salvarProduto(p); produtos++; }
    const cortes = await this.cortes();
    for (const [nome, m] of Object.entries(j.cortes || {})) {
      const c = cortes.find((x) => x.nome === nome || x.id === nome);
      if (!c) continue;
      await this.editarCorte(c.id, { ...m, por: "claude" });
      cortesMarcados++;
    }
    const existentes = await this.videos();
    for (const v of j.videos || []) {
      if (v.numero && existentes.some((e) => e.numero === Number(v.numero))) continue;
      await this.criarVideo(v, "claude");
      videos++;
    }
    await this.emFila(() => this.resolverPartes());
    return { produtos, cortesMarcados, videos };
  }
}
