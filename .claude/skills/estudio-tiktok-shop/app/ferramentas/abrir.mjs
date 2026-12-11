// Abre a tela do estúdio pra pessoa (sobe o servidor se ainda não estiver no ar) e já mostra a aba certa.
//
//   node ferramentas/abrir.mjs                     → abre no Painel
//   node ferramentas/abrir.mjs aprovar | editar | prontos | cortes | vendas | produtos | ajustes
//   node ferramentas/abrir.mjs video/V003          → abre direto num vídeo
//   node ferramentas/abrir.mjs --sem-navegador     → só garante que está no ar (devolve o endereço)
//   node ferramentas/abrir.mjs --fechar            → desliga o estúdio
//   node ferramentas/abrir.mjs --pasta entrada     → abre a pasta (entrada, vendas ou videos) no Explorer/Finder
//
// Sempre responde em JSON: { ok, url, jaEstavaAberto }.
import path from "node:path";
import { spawn, exec } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pastas, lerJSON } from "../lib/util.mjs";

const P = pastas();
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARCA = path.join(P.dados, "servidor.json");
const args = process.argv.slice(2);
const destino = (args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--pasta") || "painel").replace(/^#/, "");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function noAr() {
  const d = await lerJSON(MARCA, null);
  if (!d?.porta) return null;
  try {
    const r = await fetch(`http://127.0.0.1:${d.porta}/api/estado`, { signal: AbortSignal.timeout(2500) });
    return r.ok ? d : null;
  } catch { return null; }
}

function navegador(url) {
  const cmd = process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

async function principal() {
  const ip = args.indexOf("--pasta");
  if (ip > -1) {
    const nome = args[ip + 1];
    const alvo = { entrada: P.entrada, vendas: P.vendasEntrada, videos: P.videos }[nome];
    if (!alvo) throw new Error("Use --pasta entrada, vendas ou videos.");
    const { promises: fs } = await import("node:fs");
    await fs.mkdir(alvo, { recursive: true });
    const cmd = process.platform === "win32" ? `explorer "${alvo}"` : process.platform === "darwin" ? `open "${alvo}"` : `xdg-open "${alvo}"`;
    exec(cmd, () => {});
    return { ok: true, pasta: alvo };
  }
  if (args.includes("--fechar")) {
    const d = await noAr();
    if (!d) return { ok: true, aviso: "O estúdio já estava fechado." };
    try { process.kill(d.pid); } catch {}
    const { promises: fs } = await import("node:fs");
    await fs.rm(MARCA, { force: true }); // no Windows o processo morre sem rodar a limpeza dele
    return { ok: true, fechado: true };
  }
  let d = await noAr();
  const jaEstavaAberto = !!d;
  if (!d) {
    // sobe o servidor solto do terminal: continua rodando depois que este comando termina
    const filho = spawn(process.execPath, [path.join(RAIZ, "server.mjs")], {
      cwd: RAIZ, detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, NAO_ABRIR: "1" },
    });
    filho.unref();
    for (let i = 0; i < 40 && !d; i++) { await espera(250); d = await noAr(); }
    if (!d) throw new Error("O estúdio não subiu. Rode `node server.mjs` dentro da pasta do estúdio pra ver o erro.");
  }
  const url = `http://127.0.0.1:${d.porta}/#${destino}`;
  if (!args.includes("--sem-navegador")) navegador(url);
  return { ok: true, url, jaEstavaAberto };
}

principal()
  .then((r) => console.log(JSON.stringify(r, null, 2)))
  .catch((e) => { console.error(JSON.stringify({ ok: false, erro: e.message })); process.exit(1); });
