// Junta os cortes, e só isso. Regra do Lucas: não mexer em cor, som, enquadramento ou velocidade.
// - Cada corte é recodificado sozinho, no MESMO formato do original (resolução, quadros por segundo, cor).
// - Depois os pedaços são emendados sem recodificar de novo.
// - Única exceção de cor: quando o vídeo mistura corte HDR (iPhone) com corte comum, o comum é colocado
//   dentro do HDR do jeito padrão (o mesmo que o iPhone faz), senão ele aparece avermelhado.
// - Único ajuste de som: 20 milésimos de entrada e saída em cada emenda, pra não estalar.
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { ffmpeg, sondar } from "./midia.mjs";

const HLG = ["-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc", "-color_range", "tv"];

// partes: [{ arquivo, de?, ate? }]
export async function montar(partes, saida, { aoProgresso = () => {} } = {}) {
  if (!partes.length) throw new Error("Nenhum corte para juntar.");
  const infos = [];
  for (const p of partes) infos.push(await sondar(p.arquivo));
  const algumHdr = infos.some((i) => i.hdr);
  const ref = infos.find((i) => i.hdr) || infos[0];
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "montar-"));
  try {
    const lista = [];
    for (let k = 0; k < partes.length; k++) {
      const p = partes[k], info = infos[k];
      aoProgresso({ etapa: `corte ${k + 1} de ${partes.length}`, fracao: k / partes.length });
      const de = Number.isFinite(p.de) ? p.de : 0;
      const ate = Number.isFinite(p.ate) ? Math.min(p.ate, info.dur) : info.dur;
      const dur = Math.max(ate - de, 0.1);
      const filtros = [];
      if (info.w !== ref.w || info.h !== ref.h) filtros.push(`scale=${ref.w}:${ref.h}:force_original_aspect_ratio=increase,crop=${ref.w}:${ref.h}`);
      if (Math.abs(info.fps - ref.fps) > 0.01) filtros.push(`fps=${ref.fpsTexto}`);
      let cod;
      if (algumHdr) {
        if (!info.hdr) {
          const rin = info.faixa === "pc" || /^yuvj/.test(info.pixfmt || "") ? "full" : "limited";
          filtros.unshift(`setparams=range=${rin === "full" ? "pc" : "tv"}:color_primaries=bt709:color_trc=bt709:colorspace=bt709`,
            `zscale=tin=iec61966-2-1:t=arib-std-b67:pin=bt709:p=bt2020:min=bt709:m=bt2020nc:rin=${rin}:r=tv:npl=203`);
        }
        filtros.push("format=yuv420p10le");
        cod = ["-c:v", "libx265", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1",
          "-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc:range=limited", ...HLG];
      } else {
        // tudo comum: mantém a mesma faixa de cor do original (o iPhone grava em faixa cheia)
        const cheia = info.faixa === "pc" || /^yuvj/.test(info.pixfmt || "");
        filtros.push(cheia ? "format=yuvj420p" : "format=yuv420p");
        cod = ["-c:v", "libx265", "-preset", "fast", "-crf", "16", "-pix_fmt", cheia ? "yuvj420p" : "yuv420p", "-tag:v", "hvc1",
          "-x265-params", `log-level=error:colorprim=bt709:transfer=bt709:colormatrix=bt709:range=${cheia ? "full" : "limited"}`,
          "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", cheia ? "pc" : "tv"];
      }
      filtros.push("setsar=1");
      const audio = info.temAudio
        ? ["-af", `afade=t=in:d=0.02,afade=t=out:st=${Math.max(dur - 0.02, 0).toFixed(3)}:d=0.02`, "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2"]
        : ["-f", "lavfi", "-t", dur.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"];
      const out = path.join(tmp, `p${k}.mp4`);
      const entrada = ["-ss", de.toFixed(3), "-to", ate.toFixed(3), "-i", p.arquivo];
      if (info.temAudio) {
        await ffmpeg([...entrada, "-vf", filtros.join(","), ...cod, ...audio, "-map", "0:v:0", "-map", "0:a:0", out]);
      } else {
        await ffmpeg([...entrada, ...audio, "-vf", filtros.join(","), ...cod, "-c:a", "aac", "-b:a", "256k", "-map", "0:v:0", "-map", "1:a:0", "-shortest", out]);
      }
      lista.push(`file '${out.replace(/'/g, "'\\''")}'`);
    }
    aoProgresso({ etapa: "emendando", fracao: 0.97 });
    const txt = path.join(tmp, "lista.txt");
    await fs.writeFile(txt, lista.join("\n"));
    await fs.mkdir(path.dirname(saida), { recursive: true });
    const parcial = `${saida}.parcial.mp4`;
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", txt, "-c", "copy", "-tag:v", "hvc1", "-movflags", "+faststart", parcial]);
    await fs.rename(parcial, saida);
    const final = await sondar(saida);
    return { arquivo: saida, dur: +final.dur.toFixed(2), hdr: final.hdr, w: final.w, h: final.h };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
