// Tela do Estúdio TikTok Shop. Sem framework: cada aba é uma função que devolve HTML.
const $ = (s, el = document) => el.querySelector(s);
const tela = $("#tela");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const seg = (n) => (n == null ? "?" : `${Number(n).toFixed(n < 10 ? 1 : 0).replace(".", ",")} s`);
const dinheiro = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const quando = (iso) => { if (!iso) return ""; const d = new Date(iso); return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };

const S = { estado: null, videos: [], cortes: [], produtos: [], aba: "painel", foco: null, bandeja: [], filtro: "todos", diasVendas: 30, ultAvisos: null, assinatura: "" };

async function api(metodo, rota, corpo, extra = {}) {
  const r = await fetch(`/api/${rota}`, { method: metodo, headers: { "x-estudio": "1", ...(corpo instanceof Blob || corpo instanceof ArrayBuffer ? {} : { "content-type": "application/json" }), ...extra }, body: corpo === undefined ? undefined : corpo instanceof Blob || corpo instanceof ArrayBuffer ? corpo : JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return j;
}
function toast(msg, erro = false) {
  const t = document.createElement("div");
  t.className = `toast${erro ? " erro" : ""}`; t.textContent = msg;
  $("#toasts").append(t); setTimeout(() => t.remove(), erro ? 9000 : 5000);
}
async function acao(fn, ok) { try { await fn(); if (ok) toast(ok); await carregar(true); } catch (e) { toast(e.message, true); } }

// ---------- dados ----------
async function carregar(forcar = false) {
  const [estado, v, c, p] = await Promise.all([api("GET", "estado"), api("GET", "videos"), api("GET", "cortes"), api("GET", "produtos")]);
  const naoLidos = estado.avisosNaoLidos;
  if (S.ultAvisos != null && estado.avisos[0] && estado.avisos[0].id !== S.ultAvisos) {
    for (const a of estado.avisos) { if (a.id === S.ultAvisos) break; toast(a.texto, a.tipo === "erro"); }
  }
  S.ultAvisos = estado.avisos[0]?.id ?? null;
  const assinatura = JSON.stringify([estado.videos, estado.cortes, estado.progresso?.etapa, v.videos.map((x) => [x.id, x.status, x.versao, x.descricao, x.partes, x.pedidos.length, x.linkTikTok]), c.cortes.map((x) => [x.id, x.status, x.funcao, x.nota]), p.produtos.length]);
  Object.assign(S, { estado, videos: v.videos, cortes: c.cortes, produtos: p.produtos });
  contadores(naoLidos);
  const ocupado = document.activeElement?.matches?.("input, textarea, select") || $("#modal").open;
  if (forcar || (assinatura !== S.assinatura && !ocupado)) { S.assinatura = assinatura; render(); }
  else if (estado.progresso) atualizarProgresso();
}
function contadores() {
  const e = S.estado, v = e.videos;
  const c = { aprovar: v.aprovar, editar: v.ideia + v.fila + v.montando + v.ajuste, prontos: v.pronto, cortes: e.cortes.novos + e.cortes.semAnaliseClaude };
  for (const [k, n] of Object.entries(c)) { const el = document.querySelector(`[data-cont="${k}"]`); el.hidden = !n; el.textContent = n; }
  const st = [];
  if (e.cortes.novos) st.push(`lendo ${e.cortes.novos} corte(s) novo(s)`);
  if (e.montando) st.push(`montando o vídeo ${e.montando.replace("V", "#").replace(/#0+/, "#")}`);
  if (!e.config.pastaDrive) st.push("pasta do Drive não configurada");
  $("#statusTopo").textContent = st.join(" · ") || "tudo em dia";
}
function atualizarProgresso() {
  const p = S.estado.progresso; if (!p) return;
  const el = document.querySelector(`[data-prog="${p.video}"]`);
  if (el) { el.querySelector("i").style.width = `${Math.round((p.fracao || 0) * 100)}%`; el.nextElementSibling.textContent = `Montando: ${p.etapa}`; }
}

// ---------- peças ----------
const corteDe = (id) => S.cortes.find((c) => c.id === id);
function chipParte(p) {
  const c = corteDe(p.corte);
  const trecho = p.de != null || p.ate != null ? `${(p.de ?? 0).toString().replace(".", ",")}–${p.ate != null ? p.ate.toString().replace(".", ",") : "fim"} s` : seg(c?.dur);
  return `<span class="parte" title="${esc(c?.texto || p.nome)}">${c?.status === "lido" ? `<img src="/midia/mini/${c.id}" alt="" loading="lazy">` : ""}<span><b>${esc(p.corte || "?")}</b><small>${esc(c?.funcao || "não chegou")} · ${trecho}</small></span></span>`;
}
function listaAlertas(al) {
  if (!al?.length) return `<ul class="alertas"><li class="baixo">Nenhum alerta nas regras do TikTok Shop.</li></ul>`;
  return `<ul class="alertas">${al.map((a) => `<li class="${a.nivel}">${a.corte ? `<b>${a.corte}</b> · ` : ""}${esc(a.regra)}${a.trecho ? ` <span class="muito-fraco">(“${esc(a.trecho)}”)</span>` : ""}</li>`).join("")}</ul>`;
}
function cartaoVideo(v, { player = false, completo = true } = {}) {
  const prog = v.status === "montando" ? `<div class="barra" data-prog="${v.id}"><i style="width:${Math.round((v.progresso?.fracao || 0) * 100)}%"></i></div><div class="muito-fraco">Montando${v.progresso ? `: ${esc(v.progresso.etapa)}` : "…"}</div>` : "";
  const fila = v.status === "fila" ? `<div class="muito-fraco">${S.estado.config.montarSozinho ? (S.estado.config.umPorVez && S.estado.videos.aprovar ? "Espera você aprovar o vídeo anterior (um por vez)." : "Vai ser montado em seguida.") : "Montagem automática desligada."}</div>` : "";
  const pedidos = v.pedidos.filter((p) => !p.feito).map((p) => `<div class="pedido"><b>Você pediu:</b> ${esc(p.texto)}<div class="muito-fraco">Esperando o Claude. Abra o Claude e diga “faz os ajustes do estúdio TikTok”.</div></div>`).join("");
  const feitos = v.pedidos.filter((p) => p.feito && p.resposta).slice(-1).map((p) => `<div class="muito-fraco" style="margin-top:6px">Último ajuste: ${esc(p.resposta)}</div>`).join("");
  const b = [];
  if (v.status === "ideia") b.push(`<button class="btn prim" data-a="aprovar-ideia" data-v="${v.id}">Aprovar ideia</button>`, `<button class="btn" data-ed="${v.id}">Mudar cortes</button>`, `<button class="btn" data-a="descartar" data-v="${v.id}">Descartar</button>`);
  if (v.status === "fila") b.push(`<button class="btn" data-montar="${v.id}">Montar agora</button>`, `<button class="btn" data-ed="${v.id}">Mudar cortes</button>`);
  if (v.status === "aprovar") b.push(`<button class="btn prim" data-a="aprovar" data-v="${v.id}">Aprovar</button>`, `<button class="btn" data-ajuste="${v.id}">Pedir ajuste</button>`, `<button class="btn" data-ed="${v.id}">Eu mesmo mudo os cortes</button>`);
  if (v.status === "ajuste") b.push(`<button class="btn" data-ed="${v.id}">Eu mesmo mudo os cortes</button>`, `<button class="btn" data-a="voltar" data-v="${v.id}">Cancelar pedido</button>`);
  if (v.status === "pronto") b.push(`<a class="btn prim" href="/baixar/video/${v.id}">Baixar vídeo</a>`, `<button class="btn" data-copiar="${v.id}">Copiar descrição</button>`, `<a class="btn" href="/baixar/descricao/${v.id}">Baixar descrição</a>`, `<button class="btn ok" data-postado="${v.id}">Já postei</button>`);
  if (v.status === "postado") b.push(v.linkTikTok ? `<a class="btn" href="${esc(v.linkTikTok)}" target="_blank" rel="noopener">Ver no TikTok</a>` : `<button class="btn" data-postado="${v.id}">Colar link do TikTok</button>`, `<a class="btn" href="/baixar/video/${v.id}">Baixar de novo</a>`);
  if (v.status === "descartado") b.push(`<button class="btn" data-a="restaurar" data-v="${v.id}">Restaurar</button>`);
  const mostraPlayer = player && v.arquivo && ["aprovar", "pronto", "postado", "ajuste"].includes(v.status);
  return `<article class="cartao" id="v-${v.id}">
    <div class="video-cab"><div><h3>#${v.numero}${v.titulo ? ` · ${esc(v.titulo)}` : ""}</h3><div class="muito-fraco">${seg(v.dur || v.durEstimada)}${v.dur ? "" : " (estimado)"} · ${v.origem === "claude" ? "ideia do Claude" : "criado por você"}${v.produtoNome ? ` · ${esc(v.produtoNome)}` : ""}${v.postadoEm ? ` · postado ${quando(v.postadoEm)}` : ""}</div></div><span class="chip ${v.status}">${esc(statusNome(v.status))}</span></div>
    <div class="partes">${v.partes.map(chipParte).join('<span class="muito-fraco" style="align-self:center">→</span>')}</div>
    ${v.porque && completo ? `<div class="muito-fraco">${esc(v.porque)}</div>` : ""}
    ${prog}${fila}${v.erro ? `<div class="erro-box">Erro: ${esc(v.erro)}</div>` : ""}
    ${mostraPlayer ? `<video class="player" src="/midia/video/${v.id}?v=${v.versao || 0}" controls playsinline preload="metadata"></video>` : ""}
    ${pedidos}${feitos}
    ${completo ? listaAlertas(v.alertas) : ""}
    ${completo && ["aprovar", "pronto", "ideia", "fila"].includes(v.status) ? `<details ${v.status === "pronto" ? "open" : ""}><summary class="muito-fraco" style="margin-top:10px;cursor:pointer">Descrição do post</summary><textarea data-desc="${v.id}" placeholder="Texto que vai na descrição do TikTok">${esc(v.descricao || v.descricaoFinal || "")}</textarea><button class="btn peq" data-salvar-desc="${v.id}" style="margin-top:6px">Salvar descrição</button></details>` : ""}
    <div class="acoes">${b.join("")}</div>
  </article>`;
}
const statusNome = (s) => ({ ideia: "Ideia", fila: "Na fila", montando: "Montando", aprovar: "Para aprovar", ajuste: "Ajuste pedido", pronto: "Pronto pra postar", postado: "Postado", descartado: "Descartado" }[s] || s);
const vazio = (txt) => `<div class="cartao vazio">${txt}</div>`;

// ---------- abas ----------
const ABAS = {
  painel() {
    const e = S.estado, v = e.videos;
    const k = (n, t, aba, dest) => `<div class="cartao kpi${dest && n ? " destaque" : ""}" data-ir="${aba}"><div class="n">${n}</div><div class="t">${t}</div></div>`;
    const drive = e.config.pastaDrive
      ? `<div class="muito-fraco">Vigiando a pasta do Drive: <span class="mono">${esc(e.config.pastaDrive)}</span> (a cada ${e.config.intervaloSeg} s)</div>`
      : `<div class="pedido">Falta dizer qual pasta do Google Drive o estúdio deve vigiar. Vá em <a href="#ajustes">Ajustes</a>.</div>`;
    const montando = S.videos.find((x) => x.status === "montando");
    return `<div class="cab"><div><h1>Painel</h1><p>O que precisa de você hoje.</p></div><div class="acoes"><button class="btn" id="varrer">Procurar cortes novos agora</button></div></div>
      ${drive}
      <div class="grade g-kpi" style="margin-top:14px">
        ${k(v.aprovar, "para aprovar", "aprovar", true)}
        ${k(v.pronto, "prontos pra postar", "prontos", true)}
        ${k(v.ajuste, "ajustes esperando o Claude", "editar")}
        ${k(v.ideia, "ideias pra aprovar", "editar", true)}
        ${k(v.fila + v.montando, "na fila de montagem", "editar")}
        ${k(e.cortes.novos, "cortes novos sendo lidos", "cortes")}
        ${k(e.cortes.semAnaliseClaude, "cortes lidos, falta o Claude analisar", "cortes")}
        ${k(v.postado, "postados", "prontos")}
      </div>
      ${montando ? `<div style="margin-top:14px">${cartaoVideo(montando, { completo: false })}</div>` : ""}
      <div class="duas" style="margin-top:18px">
        <section class="cartao"><div class="cab" style="margin:0 0 8px"><h3>Avisos</h3>${e.avisosNaoLidos ? `<button class="btn peq" id="lerAvisos">Marcar como lidos</button>` : ""}</div>
          ${e.avisos.length ? `<ul class="avisos">${e.avisos.slice(0, 12).map((a) => `<li class="${a.lido ? "" : "nao-lido"}"><time>${quando(a.quando)}</time><span>${esc(a.texto)}</span></li>`).join("")}</ul>` : `<div class="muito-fraco">Nenhum aviso ainda.</div>`}
        </section>
        <section class="cartao"><h3>Como funciona</h3><ol class="fraco" style="padding-left:18px;margin:8px 0 0">
          <li>Você sobe os cortes na pasta do Drive. O estúdio percebe sozinho, lê a fala e confere as regras.</li>
          <li>No Claude, diga <b>“analisa meus cortes novos”</b>: ele marca começo, meio e fim e sugere as combinações.</li>
          <li>Em <b>Para editar</b>, aprove as ideias. O estúdio monta sozinho, um por vez, só juntando os cortes.</li>
          <li>Em <b>Para aprovar</b>, assista. Aprove ou peça ajuste por escrito.</li>
          <li>Em <b>Prontos</b>, baixe o vídeo e a descrição e poste à mão no TikTok. Depois clique em “Já postei”.</li>
          <li>Jogue o relatório de pedidos do TikTok Shop na pasta de vendas (ou em <b>Vendas</b>) pra ver os números.</li></ol></section>
      </div>`;
  },
  aprovar() {
    const l = S.videos.filter((v) => v.status === "aprovar");
    return `<div class="cab"><div><h1>Para aprovar</h1><p>Assista. Se estiver bom, aprove. Se não, peça o ajuste escrevendo o que mudar.</p></div></div>
      ${l.length ? `<div class="grade g-videos">${l.map((v) => cartaoVideo(v, { player: true })).join("")}</div>` : vazio("Nada esperando aprovação agora.")}`;
  },
  editar() {
    const grupo = (st, titulo, dica) => {
      const l = S.videos.filter((v) => st.includes(v.status));
      return l.length ? `<h2 style="margin:22px 0 4px">${titulo} <span class="muito-fraco">(${l.length})</span></h2><p class="fraco" style="margin:0 0 12px">${dica}</p><div class="grade g-videos">${l.map((v) => cartaoVideo(v, { player: v.status === "ajuste" })).join("")}</div>` : "";
    };
    const tudo = grupo(["ajuste"], "Ajustes pedidos", "Esperando o Claude fazer o que você pediu.") + grupo(["montando", "fila"], "Fila de montagem", "O estúdio monta sozinho, um de cada vez, só juntando os cortes (sem mexer em cor nem som).") + grupo(["ideia"], "Ideias pra aprovar", "Combinações sugeridas. Aprove as que fazem sentido; elas vão pra fila.");
    return `<div class="cab"><div><h1>Para editar</h1><p>Ideias, fila de montagem e ajustes pedidos.</p></div><div class="acoes">${S.videos.some((v) => v.status === "ideia") ? `<button class="btn" id="aprovarTodas">Aprovar todas as ideias</button>` : ""}<button class="btn prim" data-ir="cortes">Montar um vídeo novo com os cortes</button></div></div>
      ${tudo || vazio("Nada pra editar. Suba cortes no Drive ou monte um vídeo novo na aba Cortes.")}`;
  },
  prontos() {
    const p = S.videos.filter((v) => v.status === "pronto"), d = S.videos.filter((v) => v.status === "postado"), x = S.videos.filter((v) => v.status === "descartado");
    return `<div class="cab"><div><h1>Prontos</h1><p>Baixe o vídeo e a descrição e poste à mão no TikTok. Poste aos poucos, alternando os vídeos.</p></div></div>
      ${p.length ? `<div class="grade g-videos">${p.map((v) => cartaoVideo(v, { player: true })).join("")}</div>` : vazio("Nenhum vídeo pronto ainda.")}
      ${d.length ? `<h2 style="margin:26px 0 12px">Postados <span class="muito-fraco">(${d.length})</span></h2><div class="grade g-videos">${d.map((v) => cartaoVideo(v, { completo: false })).join("")}</div>` : ""}
      ${x.length ? `<details style="margin-top:26px"><summary class="fraco">Descartados (${x.length})</summary><div class="grade g-videos" style="margin-top:12px">${x.map((v) => cartaoVideo(v, { completo: false })).join("")}</div></details>` : ""}`;
  },
  cortes() {
    const fs = ["todos", "começo", "meio", "resultado", "fim", "completo", "sem-fala", "novos"];
    const l = S.cortes.filter((c) => S.filtro === "todos" || (S.filtro === "novos" ? c.status !== "lido" || c.funcaoPor === "auto" : c.funcao === S.filtro));
    const usos = (id) => S.videos.filter((v) => v.status !== "descartado" && v.partes.some((p) => p.corte === id)).length;
    return `<div class="cab"><div><h1>Cortes</h1><p>Seus cortes como estão no Drive. Clique em <b>+</b> pra juntar cortes num vídeo novo, na ordem em que clicar.</p></div><div class="filtros">${fs.map((f) => `<button class="${S.filtro === f ? "ativo" : ""}" data-filtro="${f}">${f}</button>`).join("")}</div></div>
      ${l.length ? `<div class="grade g-cortes">${l.map((c) => `<article class="cartao corte${S.bandeja.some((b) => b.corte === c.id) ? " na-bandeja" : ""}">
        <div class="mini" data-ver="${c.id}">${c.status === "lido" ? `<img src="/midia/mini/${c.id}" alt="" loading="lazy">` : `<div class="vazio">${c.status === "erro" ? "erro ao ler" : "lendo…"}</div>`}<span class="id">${c.id}</span>${c.dur ? `<span class="dur">${seg(c.dur)}</span>` : ""}<button class="btn peq prim add" data-add="${c.id}" title="Pôr no vídeo novo">+</button></div>
        <div class="corpo">
          <div style="display:flex;gap:6px;flex-wrap:wrap"><select data-funcao="${c.id}" style="width:auto;padding:3px 8px">${["", "começo", "meio", "resultado", "fim", "completo", "sem-fala"].map((f) => `<option ${c.funcao === f ? "selected" : ""} value="${f}">${f || "função?"}</option>`).join("")}</select>${c.funcaoPor === "auto" ? `<span class="chip" title="Sugestão automática; o Claude ainda não analisou">auto</span>` : ""}${c.hdr ? `<span class="chip hdr">HDR</span>` : ""}${usos(c.id) ? `<span class="chip">em ${usos(c.id)} vídeo(s)</span>` : ""}</div>
          <div class="fala">${esc(c.texto || (c.status === "lido" ? "(sem fala)" : ""))}</div>
          ${c.erro || c.avisoLeitura ? `<div class="erro-box">${esc(c.erro || c.avisoLeitura)}</div>` : ""}
          ${(c.alertas || []).length ? listaAlertas(c.alertas) : ""}
          ${c.nota ? `<div class="muito-fraco">Nota: ${esc(c.nota)}</div>` : ""}
          <div class="muito-fraco mono" title="${esc(c.arquivo)}">${esc(c.nome)}${c.chiadoDb != null ? ` · fundo ${c.chiadoDb} dB` : ""}</div>
        </div></article>`).join("")}</div>` : vazio(S.cortes.length ? "Nenhum corte nesse filtro." : "Nenhum corte ainda. Configure a pasta do Drive em Ajustes ou jogue vídeos na pasta de entrada.")}`;
  },
  vendas() {
    return `<div class="cab"><div><h1>Vendas</h1><p>Do relatório de pedidos de afiliado do TikTok Shop (CSV ou XLSX).</p></div>
      <div class="acoes"><select id="dias" style="width:auto">${[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [0, "tudo"]].map(([d, t]) => `<option value="${d}" ${S.diasVendas === d ? "selected" : ""}>${t}</option>`).join("")}</select>
      <label class="btn prim" style="margin:0">Importar relatório<input type="file" id="arqVendas" accept=".csv,.xlsx" hidden></label><button class="btn" data-pasta="vendas">Abrir pasta de vendas</button></div></div>
      <div id="vendasCorpo" class="vazio">Carregando…</div>`;
  },
  produtos() {
    return `<div class="cab"><div><h1>Produtos</h1><p>O que você vende. O preço e a promoção daqui servem pra conferir as falas antes de postar.</p></div><button class="btn prim" data-prod="">Novo produto</button></div>
      ${S.produtos.length ? `<div class="grade g-videos">${S.produtos.map((p) => `<article class="cartao"><div class="video-cab"><h3>${esc(p.nome)}</h3><button class="btn peq" data-prod="${p.id}">Editar</button></div>
        <div class="fraco" style="margin-top:6px">${p.preco ? `Preço: ${esc(p.preco)}<br>` : ""}${p.kit ? `Kit: ${esc(p.kit)}<br>` : ""}${p.promocao ? `Promoção: ${esc(p.promocao)}<br>` : ""}${p.comoUsar ? `Como usar: ${esc(p.comoUsar)}<br>` : ""}${p.naoPode ? `Não falar: ${esc(p.naoPode)}` : ""}</div>
        ${p.atualizadoEm ? `<div class="muito-fraco" style="margin-top:6px">Atualizado ${quando(p.atualizadoEm)}. Confira o preço na página antes de postar.</div>` : ""}</article>`).join("")}</div>` : vazio("Nenhum produto cadastrado.")}`;
  },
  ajustes() {
    const c = S.estado.config;
    return `<div class="cab"><div><h1>Ajustes</h1></div></div>
      <div class="duas"><section class="cartao"><h3>Pasta do Google Drive</h3>
        <p class="fraco">Instale o <b>Google Drive para computador</b> (drive.google.com/download). Ele cria uma pasta no seu computador que espelha o Drive. Cole aqui o caminho da pasta onde você sobe os cortes. Ex.: <span class="mono">/Users/voce/Google Drive/Meu Drive/TikTok Shop/Cortes</span> ou <span class="mono">G:\\Meu Drive\\TikTok Shop\\Cortes</span>.</p>
        <label>Caminho da pasta<input id="pastaDrive" value="${esc(c.pastaDrive)}" placeholder="caminho da pasta dos cortes no Drive"></label>
        <label>Procurar a cada (segundos)<input id="intervalo" type="number" min="15" value="${c.intervaloSeg}"></label>
        <p class="muito-fraco">Sem o Drive? Jogue os vídeos na pasta de entrada do estúdio: <button class="btn peq" data-pasta="entrada">Abrir pasta de entrada</button></p>
        <button class="btn prim" id="salvarCfg">Salvar</button></section>
      <section class="cartao"><h3>Montagem</h3>
        <label class="linha-check"><input type="checkbox" id="montarSozinho" ${c.montarSozinho ? "checked" : ""}> Montar sozinho o que estiver na fila</label>
        <label class="linha-check"><input type="checkbox" id="umPorVez" ${c.umPorVez ? "checked" : ""}> Um por vez: só monta o próximo depois que eu aprovar o anterior</label>
        <p class="muito-fraco">A montagem só junta os cortes: não mexe em cor, som, enquadramento nem velocidade. Vídeos em 4K demoram uns minutos cada.</p>
        <h3 style="margin-top:16px">Leitura da fala</h3>
        <label>Chave do Groq (opcional, deixa a leitura bem mais rápida)<input id="groq" value="${esc(c.groq)}" placeholder="cole aqui (grátis em console.groq.com/keys)"></label>
        <button class="btn prim" id="salvarCfg2">Salvar</button>
        <div class="acoes"><button class="btn" data-pasta="videos">Abrir pasta dos vídeos montados</button></div></section></div>`;
  },
};

async function renderVendas() {
  const el = $("#vendasCorpo"); if (!el) return;
  try {
    const r = await api("GET", `vendas${S.diasVendas ? `?dias=${S.diasVendas}` : ""}`);
    if (!r.total) { el.className = "cartao vazio"; el.innerHTML = `Nenhum pedido ainda.<br><br>No painel de afiliado do TikTok Shop (Central do Criador / Afiliados → Pedidos), exporte o relatório e jogue o arquivo aqui em “Importar relatório” ou na pasta de vendas. O estúdio lê sozinho.`; return; }
    const max = Math.max(...r.porDia.map((d) => d.comissao || d.valor), 1);
    el.className = "";
    el.innerHTML = `<div class="grade g-kpi"><div class="cartao kpi"><div class="n">${r.pedidos}</div><div class="t">pedidos${r.cancelados ? ` (+${r.cancelados} cancelados)` : ""}</div></div><div class="cartao kpi"><div class="n">${r.unidades}</div><div class="t">unidades</div></div><div class="cartao kpi"><div class="n">${dinheiro(r.valor)}</div><div class="t">vendido</div></div><div class="cartao kpi destaque"><div class="n">${dinheiro(r.comissao)}</div><div class="t">comissão</div></div></div>
      <div class="duas" style="margin-top:14px"><section class="cartao"><h3>Por produto</h3><table><tr><th>Produto</th><th>Pedidos</th><th>Vendido</th><th>Comissão</th></tr>${r.porProduto.map((p) => `<tr><td>${esc(p.nome)}</td><td class="n">${p.pedidos}</td><td class="n">${dinheiro(p.valor)}</td><td class="n">${dinheiro(p.comissao)}</td></tr>`).join("")}</table></section>
      <section class="cartao"><h3>Por dia</h3><table><tr><th>Dia</th><th>Pedidos</th><th></th><th>Comissão</th></tr>${r.porDia.slice(-31).map((d) => `<tr><td>${esc(d.nome)}</td><td class="n">${d.pedidos}</td><td style="width:40%"><div class="barrinha" style="width:${Math.round(((d.comissao || d.valor) / max) * 100)}%"></div></td><td class="n">${dinheiro(d.comissao)}</td></tr>`).join("")}</table></section></div>
      ${r.porConteudo.some((c) => c.nome !== "(sem informação)") ? `<section class="cartao" style="margin-top:14px"><h3>Por vídeo / origem</h3><table><tr><th>Vídeo ou origem</th><th>Pedidos</th><th>Comissão</th></tr>${r.porConteudo.map((p) => `<tr><td>${esc(p.nome)}</td><td class="n">${p.pedidos}</td><td class="n">${dinheiro(p.comissao)}</td></tr>`).join("")}</table></section>` : ""}
      <p class="muito-fraco" style="margin-top:14px">Último relatório: ${r.importacoes[0] ? `${esc(r.importacoes[0].arquivo)} em ${quando(r.importacoes[0].quando)}. Colunas reconhecidas: ${esc(Object.entries(r.importacoes[0].colunas).map(([k, v]) => `${k} = “${v}”`).join(", "))}` : "-"}</p>`;
  } catch (e) { el.textContent = e.message; }
}

function render() {
  for (const b of document.querySelectorAll("#abas button")) b.classList.toggle("ativa", b.dataset.aba === S.aba);
  tela.innerHTML = (ABAS[S.aba] || ABAS.painel)();
  if (S.aba === "vendas") renderVendas();
  renderBandeja();
  if (S.foco) { document.getElementById(`v-${S.foco}`)?.scrollIntoView({ block: "center" }); S.foco = null; }
}

function renderBandeja() {
  const b = $("#bandeja");
  b.hidden = S.aba !== "cortes" || !S.bandeja.length;
  if (b.hidden) return;
  const dur = S.bandeja.reduce((a, p) => a + (corteDe(p.corte)?.dur || 0), 0);
  b.innerHTML = `<b>Vídeo novo:</b><div class="itens">${S.bandeja.map((p, i) => `${chipParte(p)}<button class="btn peq" data-tirar="${i}" title="Tirar">×</button>`).join("")}</div><span class="muito-fraco">~${seg(dur)}</span><button class="btn" id="limparBandeja">Limpar</button><button class="btn prim" id="criarVideo">Criar e mandar montar</button>`;
}

// ---------- editor de cortes de um vídeo ----------
function abrirEditor(id) {
  const v = S.videos.find((x) => x.id === id);
  let partes = v.partes.map((p) => ({ ...p }));
  const m = $("#modal"), corpo = $("#modalCorpo");
  const desenhar = () => {
    corpo.innerHTML = `<h2>Cortes do vídeo #${v.numero}</h2><p class="fraco">Mude a ordem, tire cortes ou use só um trecho (início e fim em segundos, do corte original). Deixe em branco pra usar o corte inteiro.</p>
      ${partes.map((p, i) => { const c = corteDe(p.corte); return `<div class="ed-parte">${c?.status === "lido" ? `<img src="/midia/mini/${c.id}" alt="">` : "<span></span>"}<div><b>${esc(p.corte)}</b> <span class="muito-fraco">${esc(c?.funcao || "")} · ${seg(c?.dur)}</span><div class="muito-fraco">${esc((c?.texto || "").slice(0, 90))}</div></div>
        <input type="number" step="0.1" min="0" placeholder="início" value="${p.de ?? ""}" data-de="${i}"><input type="number" step="0.1" min="0" placeholder="fim" value="${p.ate ?? ""}" data-ate="${i}">
        <div style="display:flex;gap:4px"><button class="btn peq" data-cima="${i}">↑</button><button class="btn peq" data-baixo="${i}">↓</button><button class="btn peq" data-del="${i}">×</button></div></div>`; }).join("")}
      <label style="margin-top:12px">Adicionar corte<select id="addCorte"><option value="">escolha…</option>${S.cortes.filter((c) => c.status === "lido").map((c) => `<option value="${c.id}">${c.id} · ${esc(c.funcao || "")} · ${esc((c.texto || "").slice(0, 60))}</option>`).join("")}</select></label>
      <div class="acoes"><button class="btn prim" id="edSalvar">Salvar e montar de novo</button><button class="btn" id="edFechar">Cancelar</button></div>`;
  };
  const ler = () => { for (const el of corpo.querySelectorAll("[data-de]")) { const i = +el.dataset.de; partes[i].de = el.value === "" ? undefined : Number(el.value); } for (const el of corpo.querySelectorAll("[data-ate]")) { const i = +el.dataset.ate; partes[i].ate = el.value === "" ? undefined : Number(el.value); } };
  corpo.onclick = async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    ler();
    if (t.dataset.cima) { const i = +t.dataset.cima; if (i > 0) [partes[i - 1], partes[i]] = [partes[i], partes[i - 1]]; desenhar(); }
    else if (t.dataset.baixo) { const i = +t.dataset.baixo; if (i < partes.length - 1) [partes[i + 1], partes[i]] = [partes[i], partes[i + 1]]; desenhar(); }
    else if (t.dataset.del) { partes.splice(+t.dataset.del, 1); desenhar(); }
    else if (t.id === "edFechar") m.close();
    else if (t.id === "edSalvar") {
      try {
        await api("PATCH", `videos/${v.id}`, { partes: partes.map((p) => ({ corte: p.corte, de: p.de, ate: p.ate })) });
        if (["ideia"].includes(v.status)) await api("POST", `videos/${v.id}/aprovar-ideia`, {});
        if (v.status === "ajuste") await api("POST", `videos/${v.id}/ajuste-feito`, { resposta: "Você mesmo mudou os cortes." });
        m.close(); toast("Salvo. O vídeo foi pra fila de montagem."); carregar(true);
      } catch (err) { toast(err.message, true); }
    }
  };
  corpo.onchange = (e) => { if (e.target.id === "addCorte" && e.target.value) { ler(); partes.push({ corte: e.target.value }); desenhar(); } };
  desenhar(); m.showModal();
}

function abrirPedido(id) {
  const v = S.videos.find((x) => x.id === id);
  const m = $("#modal"), corpo = $("#modalCorpo");
  corpo.innerHTML = `<h2>Pedir ajuste no vídeo #${v.numero}</h2><p class="fraco">Escreva do seu jeito o que quer mudar. Ex.: “o C27 está longo, deixa só 2 segundos”, “troca o final pelo C11”, “tira o começo”. O Claude faz quando você abrir a conversa com ele, ou você mesmo muda em “Eu mesmo mudo os cortes”.</p>
    <textarea id="txtAjuste" autofocus></textarea><div class="acoes"><button class="btn prim" id="enviarAjuste">Enviar pedido</button><button class="btn" id="fecharModal">Cancelar</button></div>`;
  corpo.onclick = async (e) => {
    if (e.target.id === "fecharModal") m.close();
    if (e.target.id === "enviarAjuste") { try { await api("POST", `videos/${id}/ajuste`, { texto: $("#txtAjuste").value }); m.close(); toast("Pedido anotado. Está em Para editar → Ajustes pedidos."); carregar(true); } catch (err) { toast(err.message, true); } }
  };
  corpo.onchange = null; m.showModal();
}

function abrirPostado(id) {
  const m = $("#modal"), corpo = $("#modalCorpo");
  corpo.innerHTML = `<h2>Marcar como postado</h2><label>Link do vídeo no TikTok (opcional)<input id="linkTT" placeholder="https://www.tiktok.com/@.../video/..."></label><div class="acoes"><button class="btn prim" id="okPost">Salvar</button><button class="btn" id="fecharModal">Cancelar</button></div>`;
  corpo.onclick = async (e) => {
    if (e.target.id === "fecharModal") m.close();
    if (e.target.id === "okPost") { try { await api("POST", `videos/${id}/postado`, { link: $("#linkTT").value.trim() }); m.close(); toast("Marcado como postado."); carregar(true); } catch (err) { toast(err.message, true); } }
  };
  corpo.onchange = null; m.showModal();
}

function abrirProduto(id) {
  const p = S.produtos.find((x) => x.id === id) || {};
  const m = $("#modal"), corpo = $("#modalCorpo");
  const campo = (k, t, area = false, ph = "") => `<label>${t}${area ? `<textarea data-k="${k}" placeholder="${ph}">${esc(p[k] || "")}</textarea>` : `<input data-k="${k}" value="${esc(p[k] || "")}" placeholder="${ph}">`}</label>`;
  corpo.innerHTML = `<h2>${p.nome ? esc(p.nome) : "Novo produto"}</h2>${campo("nome", "Nome")}${campo("preco", "Preço atual na página", false, "ex.: R$ 89,90 o kit")}${campo("kit", "O que vem", false, "ex.: 2 unidades")}${campo("promocao", "Promoção atual", false, "ex.: 2 pelo preço de 1, até 15/12")}${campo("comoUsar", "Como usar (da embalagem)", true)}${campo("naoPode", "O que não falar", true)}${campo("descricaoPadrao", "Descrição padrão do post", true, "texto + hashtags; os vídeos sem descrição própria usam esta")}${campo("link", "Link do produto")}
    <div class="acoes"><button class="btn prim" id="okProd">Salvar</button>${p.id ? `<button class="btn" id="delProd">Excluir</button>` : ""}<button class="btn" id="fecharModal">Cancelar</button></div>`;
  corpo.onclick = async (e) => {
    if (e.target.id === "fecharModal") m.close();
    if (e.target.id === "delProd" && confirm("Excluir este produto?")) { await api("DELETE", `produtos/${p.id}`); m.close(); carregar(true); }
    if (e.target.id === "okProd") { const b = { id: p.id }; for (const el of corpo.querySelectorAll("[data-k]")) b[el.dataset.k] = el.value; try { await api("POST", "produtos", b); m.close(); toast("Produto salvo."); carregar(true); } catch (err) { toast(err.message, true); } }
  };
  corpo.onchange = null; m.showModal();
}

function verCorte(id) {
  const c = corteDe(id), m = $("#modal"), corpo = $("#modalCorpo");
  corpo.innerHTML = `<h2>${c.id} <span class="muito-fraco">${esc(c.nome)}</span></h2><video class="player" src="/midia/corte/${c.id}" controls autoplay playsinline></video><p class="fraco">${esc(c.texto)}</p>
    <label>Nota sobre este corte<textarea id="notaCorte">${esc(c.nota || "")}</textarea></label><div class="acoes"><button class="btn prim" id="salvarNota">Salvar nota</button><button class="btn" id="releer">Ler de novo</button><button class="btn" id="fecharModal">Fechar</button></div>`;
  corpo.onclick = async (e) => {
    if (e.target.id === "fecharModal") m.close();
    if (e.target.id === "salvarNota") { await api("PATCH", `cortes/${id}`, { nota: $("#notaCorte").value }); m.close(); carregar(true); }
    if (e.target.id === "releer") { await api("PATCH", `cortes/${id}`, { reler: true }); m.close(); toast("Vou ler de novo."); carregar(true); }
  };
  corpo.onchange = null; m.showModal();
  m.addEventListener("close", () => { const vid = corpo.querySelector("video"); if (vid) vid.pause(); }, { once: true });
}

// ---------- eventos ----------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("button, [data-ir], [data-ver]");
  if (!t) return;
  const d = t.dataset;
  if (t.closest("#abas") && d.aba) { location.hash = d.aba; return; }
  if (d.ir) { location.hash = d.ir; return; }
  if (d.a) return acao(() => api("POST", `videos/${d.v}/${d.a}`, {}), { "aprovar-ideia": "Ideia aprovada: foi pra fila.", aprovar: "Aprovado! Está em Prontos.", descartar: "Descartado.", voltar: "Pedido cancelado.", restaurar: "Restaurado." }[d.a]);
  if (d.montar) return acao(() => api("POST", `videos/${d.montar}/montar`, {}).then(() => api("POST", "config", { montarSozinho: true })), "Vai montar em seguida.");
  if (d.ed) return abrirEditor(d.ed);
  if (d.ajuste) return abrirPedido(d.ajuste);
  if (d.postado) return abrirPostado(d.postado);
  if (d.prod !== undefined) return abrirProduto(d.prod);
  if (d.ver && !e.target.closest("[data-add]")) return verCorte(d.ver);
  if (d.filtro) { S.filtro = d.filtro; return render(); }
  if (d.add) { const i = S.bandeja.findIndex((p) => p.corte === d.add); S.bandeja.push({ corte: d.add }); return render(); }
  if (d.tirar) { S.bandeja.splice(+d.tirar, 1); return render(); }
  if (d.copiar) { const v = S.videos.find((x) => x.id === d.copiar); const txt = document.querySelector(`[data-desc="${d.copiar}"]`)?.value ?? v.descricaoFinal; await navigator.clipboard.writeText(txt || ""); return toast("Descrição copiada."); }
  if (d.salvarDesc) return acao(() => api("PATCH", `videos/${d.salvarDesc}`, { descricao: document.querySelector(`[data-desc="${d.salvarDesc}"]`).value }), "Descrição salva.");
  if (d.pasta) return acao(() => api("POST", "abrir-pasta", { qual: d.pasta }));
  if (t.id === "varrer") return acao(() => api("POST", "varrer"), "Procurando…");
  if (t.id === "lerAvisos") return acao(() => api("POST", "avisos/lidos"));
  if (t.id === "aprovarTodas") return acao(async () => { for (const v of S.videos.filter((x) => x.status === "ideia")) await api("POST", `videos/${v.id}/aprovar-ideia`, {}); }, "Todas aprovadas: foram pra fila.");
  if (t.id === "limparBandeja") { S.bandeja = []; return render(); }
  if (t.id === "criarVideo") return acao(async () => { const r = await api("POST", "videos", { partes: S.bandeja }); S.bandeja = []; S.foco = r.video.id; location.hash = "editar"; }, "Vídeo criado e na fila de montagem.");
  if (t.id === "salvarCfg" || t.id === "salvarCfg2") return acao(() => api("POST", "config", { pastaDrive: $("#pastaDrive").value.trim(), intervaloSeg: Number($("#intervalo").value), montarSozinho: $("#montarSozinho").checked, umPorVez: $("#umPorVez").checked, ...($("#groq").value && $("#groq").value !== "••••" ? { groq: $("#groq").value.trim() } : {}) }), "Ajustes salvos.");
});
document.addEventListener("change", async (e) => {
  const d = e.target.dataset;
  if (d.funcao) return acao(() => api("PATCH", `cortes/${d.funcao}`, { funcao: e.target.value || null }));
  if (e.target.id === "dias") { S.diasVendas = Number(e.target.value); return renderVendas(); }
  if (e.target.id === "arqVendas" && e.target.files[0]) {
    const f = e.target.files[0];
    return acao(async () => { const r = await api("POST", "vendas/importar", await f.arrayBuffer(), { "x-arquivo": f.name }); toast(`${r.linhas} linhas lidas, ${r.novos} pedidos novos.`); renderVendas(); });
  }
});
window.addEventListener("hashchange", () => { const [aba, id] = location.hash.slice(1).split("/"); S.aba = ABAS[aba] ? aba : aba === "video" ? "editar" : "painel"; if (aba === "video" && id) { const v = S.videos.find((x) => x.id === id); if (v) S.aba = { aprovar: "aprovar", pronto: "prontos", postado: "prontos" }[v.status] || "editar"; S.foco = id; } render(); });

(async () => {
  const [aba, id] = location.hash.slice(1).split("/");
  S.aba = ABAS[aba] ? aba : "painel";
  try { await carregar(true); } catch (e) { tela.innerHTML = vazio(`Não consegui falar com o estúdio: ${esc(e.message)}`); }
  if (aba === "video" && id) window.dispatchEvent(new HashChangeEvent("hashchange"));
  setInterval(() => carregar().catch(() => {}), 4000);
})();
