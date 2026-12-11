// Comandos do Claude para o estúdio TikTok Shop. Fala com o estúdio aberto (sobe ele se precisar). Sempre responde JSON.
//
//   node ferramentas/estudio.mjs estado                       → resumo: cortes novos, vídeos por etapa, ajustes pedidos, avisos
//   node ferramentas/estudio.mjs cortes [--novos]             → lista os cortes com fala, função, alertas (--novos: só os ainda sem análise do Claude)
//   node ferramentas/estudio.mjs corte C07 '{"funcao":"fim","nota":"...","alertasClaude":[...]}'
//   node ferramentas/estudio.mjs videos [status]              → lista os vídeos (ideia, fila, aprovar, ajuste, pronto, postado…)
//   node ferramentas/estudio.mjs pendentes                    → ajustes que a pessoa pediu na tela e ainda não foram feitos
//   node ferramentas/estudio.mjs criar "C19 C27:3:6 C30 C41" '{"titulo":"...","descricao":"...","porque":"...","status":"ideia"}'
//   node ferramentas/estudio.mjs editar V003 '{"partes":["C19","C27:3:5"],"descricao":"..."}'
//   node ferramentas/estudio.mjs acao V003 ajuste-feito '{"resposta":"Encurtei o C27 para 2 s"}'   (aprovar-ideia, montar, aprovar, postado, descartar…)
//   node ferramentas/estudio.mjs importar arquivo.json         → produtos, funções dos cortes e ideias de vídeo de uma vez
//   node ferramentas/estudio.mjs produto '{"nome":"...","preco":"...","descricaoPadrao":"..."}'
//   node ferramentas/estudio.mjs vendas [dias]
//   node ferramentas/estudio.mjs varrer                       → procura cortes novos agora
//   node ferramentas/estudio.mjs config '{"pastaDrive":"/Users/.../Meu Drive/TikTok Shop/Cortes"}'
import path from "node:path";
import { promises as fs } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pastas, lerJSON } from "../lib/util.mjs";

const P = pastas();
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const [cmd, ...args] = process.argv.slice(2);

async function base() {
  let d = await lerJSON(path.join(P.dados, "servidor.json"), null);
  const ok = async () => { try { return d?.porta && (await fetch(`http://127.0.0.1:${d.porta}/api/estado`, { signal: AbortSignal.timeout(2500) })).ok; } catch { return false; } };
  if (!(await ok())) {
    execFileSync(process.execPath, [path.join(AQUI, "abrir.mjs"), "--sem-navegador"], { stdio: "ignore" });
    d = await lerJSON(path.join(P.dados, "servidor.json"), null);
  }
  return `http://127.0.0.1:${d.porta}`;
}
async function api(metodo, rota, corpo) {
  const r = await fetch(`${await base()}/api/${rota}`, {
    method: metodo,
    headers: { "x-estudio": "1", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
  return j;
}
const json = (s, padrao = {}) => (s ? JSON.parse(s) : padrao);

async function principal() {
  switch (cmd) {
    case "estado": return api("GET", "estado");
    case "cortes": {
      const { cortes } = await api("GET", "cortes");
      const l = args.includes("--novos") ? cortes.filter((c) => c.status === "lido" && c.funcaoPor === "auto") : cortes;
      return l.map((c) => ({ id: c.id, nome: c.nome, status: c.status, dur: c.dur, hdr: c.hdr, chiadoDb: c.chiadoDb, silencios: c.silencios, funcao: c.funcao, funcaoPor: c.funcaoPor, produto: c.produto, texto: c.texto, alertas: (c.alertas || []).map((a) => `${a.nivel}: ${a.regra}`), nota: c.nota, erro: c.erro || c.avisoLeitura }));
    }
    case "corte": return api("PATCH", `cortes/${args[0]}`, { ...json(args[1]), por: "claude" });
    case "videos": {
      const { videos } = await api("GET", "videos");
      return videos.filter((v) => !args[0] || v.status === args[0]).map((v) => ({ id: v.id, numero: v.numero, titulo: v.titulo, status: v.status, partes: v.partes.map((p) => `${p.corte || p.nome}${p.de != null || p.ate != null ? `:${p.de ?? 0}:${p.ate ?? ""}` : ""}`).join(" "), dur: v.dur || v.durEstimada, alertas: v.alertas.map((a) => `${a.nivel}: ${a.regra}`), descricao: v.descricaoFinal, pedidos: v.pedidos.filter((p) => !p.feito).map((p) => p.texto), erro: v.erro }));
    }
    case "pendentes": {
      const { videos } = await api("GET", "videos");
      return videos.filter((v) => v.status === "ajuste").map((v) => ({ id: v.id, numero: v.numero, partes: v.partes, pedidos: v.pedidos.filter((p) => !p.feito), descricao: v.descricaoFinal }));
    }
    case "criar": return api("POST", "videos", { partes: String(args[0] || "").split(/\s+/).filter(Boolean), origem: "claude", status: "ideia", ...json(args[1]) });
    case "editar": return api("PATCH", `videos/${args[0]}`, { ...json(args[1]), por: "claude" });
    case "acao": return api("POST", `videos/${args[0]}/${args[1]}`, json(args[2]));
    case "importar": return api("POST", "importar-ideias", JSON.parse(await fs.readFile(args[0], "utf8")));
    case "produto": return api("POST", "produtos", json(args[0]));
    case "vendas": return api("GET", `vendas${args[0] ? `?dias=${args[0]}` : ""}`);
    case "varrer": return api("POST", "varrer");
    case "config": return api("POST", "config", json(args[0]));
    default: throw new Error("Comando desconhecido. Veja o topo de ferramentas/estudio.mjs.");
  }
}

principal()
  .then((r) => console.log(JSON.stringify(r, null, 2)))
  .catch((e) => { console.error(JSON.stringify({ ok: false, erro: e.message })); process.exit(1); });
