// Tudo que mexe com arquivo de vídeo: ler informações, tirar miniatura, medir chiado e transcrever.
// Nada aqui altera o vídeo original.
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export function rodar(cmd, args, { tempo = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; if (err.length > 200_000) err = err.slice(-100_000); });
    const timer = tempo ? setTimeout(() => { p.kill(); reject(new Error(`${cmd} demorou demais`)); }, tempo) : null;
    p.on("error", (e) => { clearTimeout(timer); reject(e.code === "ENOENT" ? new Error(`Não achei o programa “${cmd}” no computador.`) : e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ out, err });
      else reject(Object.assign(new Error(`${cmd} falhou (código ${code}): ${err.split("\n").filter(Boolean).slice(-4).join(" | ").slice(0, 600)}`), { out, err }));
    });
  });
}

export const ffmpeg = (args, o) => rodar("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", "-y", ...args], o);

// Informações do vídeo, incluindo o formato de cor (HDR do iPhone ou comum).
export async function sondar(arquivo) {
  const { out } = await rodar("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", arquivo]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  let w = v ? Number(v.width) : 0, h = v ? Number(v.height) : 0;
  const rot = Number(v?.tags?.rotate || v?.side_data_list?.find((x) => x.rotation !== undefined)?.rotation || 0);
  if (Math.abs(rot) === 90 || Math.abs(rot) === 270) [w, h] = [h, w];
  const [n, d] = String(v?.r_frame_rate || "30/1").split("/");
  return {
    dur: Number(j.format.duration) || 0,
    w, h,
    fps: Number(n) / (Number(d) || 1),
    fpsTexto: v?.r_frame_rate || "30/1",
    hdr: !!v && /arib-std-b67|smpte2084/.test(v.color_transfer || ""),
    transfer: v?.color_transfer || null,
    faixa: v?.color_range || null,
    pixfmt: v?.pix_fmt || null,
    codec: v?.codec_name || null,
    temAudio: !!a,
    gravadoEm: j.format?.tags?.creation_time || v?.tags?.creation_time || null,
  };
}

// Miniatura só para a tela (o vídeo não muda). Vídeo HDR é convertido só na miniatura pra não ficar desbotada.
export async function miniatura(arquivo, saida, info, em = null) {
  const t = em ?? Math.min(Math.max(info.dur * 0.4, 0), Math.max(info.dur - 0.1, 0));
  const cor = info.hdr
    ? "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
    : "";
  await fs.mkdir(path.dirname(saida), { recursive: true });
  try { await ffmpeg(["-ss", t.toFixed(2), "-i", arquivo, "-frames:v", "1", "-vf", `${cor}scale=360:-2`, "-q:v", "4", saida]); }
  catch { await ffmpeg(["-ss", t.toFixed(2), "-i", arquivo, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", saida]); }
  return saida;
}

// Mede o som: chiado de fundo (dB) e os trechos em silêncio. Serve pra avisar, nunca pra mexer no áudio.
export async function medirSom(arquivo) {
  try {
    const { err } = await rodar("ffmpeg", ["-hide_banner", "-nostdin", "-i", arquivo, "-vn", "-af", "silencedetect=n=-35dB:d=0.4,astats=metadata=0", "-f", "null", "-"]);
    const fundo = Number((err.match(/Noise floor dB:\s*(-?[\d.]+|-inf)/) || [])[1]);
    const ini = [...err.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    const fim = [...err.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    const silencios = ini.map((s, i) => ({ de: +s.toFixed(2), ate: fim[i] != null ? +fim[i].toFixed(2) : null }));
    return { chiadoDb: isFinite(fundo) ? +fundo.toFixed(1) : null, silencios };
  } catch {
    return { chiadoDb: null, silencios: [] };
  }
}

async function pythonCmd() {
  for (const c of process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"]) {
    try { await rodar(c, ["--version"]); return c; } catch {}
  }
  return null;
}

// Transcrição: 1º Groq (se tiver chave), 2º faster-whisper no computador, 3º whisper-cli (se instalado).
export async function transcrever(arquivo, config = {}) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "tts-"));
  const wav = path.join(tmp, "a.wav");
  try {
    await ffmpeg(["-i", arquivo, "-vn", "-ac", "1", "-ar", "16000", wav]);
    const chave = process.env.GROQ_API_KEY || config.groq;
    if (chave) {
      try {
        const corpo = new FormData();
        corpo.append("file", new Blob([await fs.readFile(wav)], { type: "audio/wav" }), "a.wav");
        corpo.append("model", "whisper-large-v3-turbo");
        corpo.append("language", "pt");
        corpo.append("response_format", "json");
        const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${chave}` }, body: corpo, signal: AbortSignal.timeout(120_000) });
        const j = await r.json();
        if (r.ok && typeof j.text === "string") return { texto: j.text.trim(), via: "groq" };
      } catch {}
    }
    const py = await pythonCmd();
    if (py) {
      try {
        const { out } = await rodar(py, [path.join(AQUI, "..", "ferramentas", "transcrever_local.py"), wav], { tempo: 20 * 60_000 });
        const j = JSON.parse(out.trim().split("\n").pop());
        return { texto: String(j.text || "").trim(), via: "local" };
      } catch {}
    }
    const modelo = config.whisperModelo || process.env.WHISPER_MODELO;
    if (modelo) {
      const { out } = await rodar("whisper-cli", ["-m", modelo, "-l", "pt", "-f", wav, "-nt", "-np"], { tempo: 20 * 60_000 });
      return { texto: out.replace(/\s+/g, " ").trim(), via: "whisper-cli" };
    }
    throw new Error("Sem transcrição: instale o faster-whisper (python -m pip install faster-whisper) ou coloque uma chave grátis do Groq em Ajustes.");
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

export async function conferirFerramentas() {
  const r = {};
  for (const [nome, cmd] of [["ffmpeg", "ffmpeg"], ["ffprobe", "ffprobe"]]) {
    try { await rodar(cmd, ["-version"]); r[nome] = true; } catch { r[nome] = false; }
  }
  try { const { out } = await rodar("ffmpeg", ["-hide_banner", "-encoders"]); r.x265 = /libx265/.test(out); r.x264 = /libx264/.test(out); } catch { r.x265 = r.x264 = false; }
  try { const { out } = await rodar("ffmpeg", ["-hide_banner", "-filters"]); r.zscale = /\bzscale\b/.test(out); } catch { r.zscale = false; }
  const py = await pythonCmd();
  r.python = !!py;
  r.fasterWhisper = false;
  if (py) { try { await rodar(py, ["-c", "import faster_whisper"]); r.fasterWhisper = true; } catch {} }
  return r;
}
