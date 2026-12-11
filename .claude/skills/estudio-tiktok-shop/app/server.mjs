// Estúdio TikTok Shop: servidor local (só no seu computador) com a tela e a API. Rode com: node server.mjs
// Sem dependências: precisa do Node 20+ e do FFmpeg.
import http from "node:http";
import { createReadStream, promises as fs, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { pastas, mimeDe } from "./lib/util.mjs";
import { Estudio } from "./lib/estudio.mjs";

const P = pastas();
const estudio = new Estudio(P);
const PORTA_INICIAL = Number(process.env.PORTA || 4848);
const MARCA = path.join(P.dados, "servidor.json");

const responder = (res, status, dados) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(dados)); };

async function lerCorpo(req, limite = 50 * 1024 * 1024) {
  const partes = []; let total = 0;
  for await (const p of req) { total += p.length; if (total > limite) throw Object.assign(new Error("Arquivo grande demais."), { status: 413 }); partes.push(p); }
  return Buffer.concat(partes);
}
async function lerJSONCorpo(req) {
  const b = await lerCorpo(req, 2 * 1024 * 1024);
  if (!b.length) return {};
  try { return JSON.parse(b.toString("utf8")); } catch { throw Object.assign(new Error("Pedido com JSON inválido."), { status: 400 }); }
}

async function servirArquivo(req, res, arquivo, { baixarComo = null } = {}) {
  let st;
  try { st = await fs.stat(arquivo); } catch { return responder(res, 404, { erro: "Arquivo não encontrado." }); }
  const tipo = mimeDe(arquivo);
  const extra = baixarComo ? { "Content-Disposition": `attachment; filename="${baixarComo.replace(/[^\w.\- ]/g, "_")}"` } : {};
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range) && !baixarComo) {
    const [ini, fim] = range.slice(6).split("-");
    const a = ini === "" ? Math.max(0, st.size - Number(fim)) : Number(ini);
    const b = ini === "" || fim === "" ? st.size - 1 : Math.min(Number(fim), st.size - 1);
    if (a > b || a >= st.size) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { "Content-Type": tipo, "Content-Length": b - a + 1, "Content-Range": `bytes ${a}-${b}/${st.size}`, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
    return createReadStream(arquivo, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { "Content-Type": tipo, "Content-Length": st.size, "Accept-Ranges": "bytes", "Cache-Control": "no-cache", ...extra });
  if (req.method === "HEAD") return res.end();
  createReadStream(arquivo).pipe(res);
}

// Só aceita mudanças vindas da própria tela (outro site aberto no navegador não mexe no estúdio).
function origemOk(req, porta) {
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || ""))) return false;
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origem = req.headers.origin;
  if (origem && !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${porta}$`).test(origem)) return false;
  return req.headers["x-estudio"] === "1";
}

function rotas(ref) {
  return async (req, res) => {
    try {
      if (!origemOk(req, ref.porta)) return responder(res, 403, { erro: "Pedido recusado." });
      const url = new URL(req.url, "http://127.0.0.1");
      const cam = decodeURIComponent(url.pathname);
      const m = req.method;
      if (cam.startsWith("/api/")) {
        const s = cam.slice(5).split("/").filter(Boolean);
        if (m === "GET" && s[0] === "estado") return responder(res, 200, await estudio.estado());
        if (m === "POST" && s[0] === "config") return responder(res, 200, await estudio.salvarConfig(await lerJSONCorpo(req)));
        if (m === "POST" && s[0] === "varrer") return responder(res, 200, await estudio.varrer());
        if (m === "POST" && s[0] === "avisos" && s[1] === "lidos") return responder(res, 200, await estudio.marcarAvisosLidos());
        if (m === "POST" && s[0] === "abrir-pasta") {
          const qual = (await lerJSONCorpo(req)).qual;
          const est = await estudio.estado();
          const alvo = { drive: est.pastas.drive, entrada: P.entrada, vendas: P.vendasEntrada, videos: P.videos }[qual];
          if (!alvo) return responder(res, 400, { erro: "Pasta desconhecida." });
          await fs.mkdir(alvo, { recursive: true });
          exec(process.platform === "win32" ? `explorer "${alvo}"` : process.platform === "darwin" ? `open "${alvo}"` : `xdg-open "${alvo}"`, () => {});
          return responder(res, 200, { ok: true, pasta: alvo });
        }
        if (s[0] === "cortes") {
          if (m === "GET" && s.length === 1) return responder(res, 200, { cortes: await estudio.cortes() });
          if (m === "PATCH" && s.length === 2) return responder(res, 200, { corte: await estudio.editarCorte(s[1], await lerJSONCorpo(req)) });
        }
        if (s[0] === "videos") {
          if (m === "GET" && s.length === 1) return responder(res, 200, { videos: await estudio.listaVideos() });
          if (m === "POST" && s.length === 1) { const b = await lerJSONCorpo(req); return responder(res, 201, { video: await estudio.criarVideo(b, b.origem === "claude" ? "claude" : "voce") }); }
          if (m === "PATCH" && s.length === 2) { const b = await lerJSONCorpo(req); return responder(res, 200, { video: await estudio.editarVideo(s[1], b, b.por === "claude" ? "claude" : "voce") }); }
          if (m === "POST" && s.length === 3) return responder(res, 200, { video: await estudio.acao(s[1], s[2], await lerJSONCorpo(req)) });
        }
        if (s[0] === "produtos") {
          if (m === "GET") return responder(res, 200, { produtos: await estudio.produtos() });
          if (m === "POST") return responder(res, 200, { produto: await estudio.salvarProduto(await lerJSONCorpo(req)) });
          if (m === "DELETE" && s[1]) return responder(res, 200, await estudio.excluirProduto(s[1]));
        }
        if (s[0] === "vendas") {
          if (m === "GET") return responder(res, 200, await estudio.vendas(url.searchParams.get("dias")));
          if (m === "POST" && s[1] === "importar") {
            const nome = String(req.headers["x-arquivo"] || "relatorio.csv");
            return responder(res, 200, await estudio.importarVendas(nome, await lerCorpo(req)));
          }
        }
        if (m === "POST" && s[0] === "importar-ideias") return responder(res, 200, await estudio.importarIdeias(await lerJSONCorpo(req)));
        return responder(res, 404, { erro: "Rota não encontrada." });
      }
      if (cam.startsWith("/midia/")) {
        const [, , tipo, id] = cam.split("/");
        if (tipo === "mini" && /^C\d+$/.test(id)) return servirArquivo(req, res, path.join(P.miniaturas, `${id}.jpg`));
        if (tipo === "corte") { const c = (await estudio.cortes()).find((x) => x.id === id); if (c) return servirArquivo(req, res, c.arquivo); }
        if (tipo === "video" && /^V\d+$/.test(id)) return servirArquivo(req, res, path.join(P.videos, `${id}.mp4`));
        return responder(res, 404, { erro: "Não encontrado." });
      }
      if (cam.startsWith("/baixar/")) {
        const [, , tipo, id] = cam.split("/");
        const v = (await estudio.listaVideos()).find((x) => x.id === id);
        if (!v) return responder(res, 404, { erro: "Vídeo não encontrado." });
        const base = `tiktok-${String(v.numero).padStart(2, "0")}${v.titulo ? `-${v.titulo}` : ""}`.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "-").slice(0, 60);
        if (tipo === "video") return servirArquivo(req, res, path.join(P.videos, `${id}.mp4`), { baixarComo: `${base}.mp4` });
        if (tipo === "descricao") {
          res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.txt"` });
          return res.end(v.descricaoFinal || "");
        }
      }
      // tela
      let arq = path.join(P.publico, cam === "/" ? "index.html" : cam);
      if (!arq.startsWith(P.publico)) return responder(res, 403, { erro: "Recusado." });
      return servirArquivo(req, res, arq);
    } catch (e) {
      return responder(res, e.status || 500, { erro: e.message });
    }
  };
}

// Vigias: procuram cortes novos, leem um por vez, montam a fila e leem relatórios de vendas.
function vigias() {
  let ultimaVarredura = 0;
  const ciclo = async () => {
    try {
      const c = await estudio.config();
      if (Date.now() - ultimaVarredura > Math.min(c.intervaloSeg * 1000, 60_000) || ultimaVarredura === 0) {
        ultimaVarredura = Date.now();
        await estudio.varrer();
        await estudio.vigiarVendas();
      }
    } catch (e) { console.error("[vigia]", e.message); }
  };
  setInterval(ciclo, 5000); ciclo();
  setInterval(() => { estudio.lerProximo().catch((e) => console.error("[ler]", e.message)); }, 3000);
  setInterval(() => { estudio.montarProximo().catch((e) => console.error("[montar]", e.message)); }, 4000);
}

async function iniciar() {
  for (const d of [P.dados, P.entrada, P.vendasEntrada, P.videos, P.miniaturas]) await fs.mkdir(d, { recursive: true });
  await estudio.recuperar();
  const ref = { porta: PORTA_INICIAL };
  const srv = http.createServer(rotas(ref));
  await new Promise((resolve, reject) => {
    const tentar = () => {
      srv.once("error", (e) => { if (e.code === "EADDRINUSE" && ref.porta < PORTA_INICIAL + 20) { ref.porta++; tentar(); } else reject(e); });
      srv.listen(ref.porta, "127.0.0.1", resolve);
    };
    tentar();
  });
  writeFileSync(MARCA, JSON.stringify({ porta: ref.porta, pid: process.pid }));
  const sair = () => { try { unlinkSync(MARCA); } catch {} process.exit(0); };
  process.on("SIGINT", sair); process.on("SIGTERM", sair);
  vigias();
  const url = `http://127.0.0.1:${ref.porta}`;
  console.log(`Estúdio TikTok Shop no ar: ${url}`);
  if (!process.env.NAO_ABRIR) exec(process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`, () => {});
}
iniciar();
