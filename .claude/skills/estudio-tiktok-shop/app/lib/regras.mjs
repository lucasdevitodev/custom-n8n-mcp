// Conferência automática da fala contra as regras do TikTok Shop (referencias/regras-tiktok-shop.md).
// É um primeiro filtro: o Claude revisa depois. Nível: "alto" (não postar assim), "medio" (só se for verdade / conferir), "baixo" (atenção).
const R = [
  { nivel: "alto", re: /\b(cura|curar|curou|trata|tratamento de|previne)\b/i, regra: "Saúde: não pode dizer que cura, trata ou previne." },
  { nivel: "alto", re: /\b(garantid[oa]s?|resultado garantido|funciona pra todo mundo|efeito permanente|para sempre|nunca mais)\b/i, regra: "Promessa absoluta (garantido, permanente, pra todo mundo)." },
  { nivel: "alto", re: /\b100 ?%|cem por cento/i, regra: "Exagero: “100%”." },
  { nivel: "alto", re: /acaba(ndo|r)? com (os |meus |seus )?(cabelos? )?brancos?/i, regra: "Exagero: “acabar com os brancos” (o produto reduz aos poucos)." },
  { nivel: "alto", re: /\b(o melhor|a melhor|melhor do (mundo|mercado)|n[ºo°] ?1|número 1|o mais barato)\b/i, regra: "Superlativo sem prova (o melhor, nº 1, o mais barato)." },
  { nivel: "alto", re: /\b(shopee|mercado livre|amazon|magalu|link na bio|whats(app)?|me chama no|meu site|direct)\b/i, regra: "Manda a pessoa pra fora do TikTok Shop." },
  { nivel: "alto", re: /\b(caridade|doa(r|ção|mos))\b/i, regra: "“Parte da venda pra caridade” é proibido." },
  { nivel: "medio", re: /esgot|antes que acab|últimas unidades|ultimas unidades|só hoje|so hoje|acaba (logo|rápido|rapido)/i, regra: "Urgência/escassez: só se for verdade no dia em que postar." },
  { nivel: "medio", re: /\bR\$|\breais\b|\bpaguei\b|\bdesconto\b|pre[çc]o (caiu|baixou|abaixou)|era mais de/i, regra: "Preço/desconto: conferir com a página do produto no dia de postar." },
  { nivel: "medio", re: /\b(2|dois|duas)\b.{0,40}pelo pre[çc]o de (1|um|uma)\b|\b2 por 1\b/i, regra: "Promoção “2 pelo preço de 1”: conferir se o kit continua assim no dia de postar." },
  { nivel: "medio", re: /cabelo seco/i, regra: "Uso diferente da embalagem (embalagem: cabelo molhado)." },
  { nivel: "medio", re: /\b(\d+|cinco|três|tres|quatro|dez) minutos\b/i, regra: "Tempo de uso: conferir com a embalagem do produto." },
  { nivel: "baixo", re: /\b(resolv\w*|salv(ando|ou|ação|acao)|milagr\w*)\b/i, regra: "Promessa forte: “ajuda a reduzir” é mais seguro que “resolve/salva”." },
  { nivel: "baixo", re: /\b(antes e (o )?depois|depois da (primeira|segunda|terceira) lav\w*|resultado)\b/i, regra: "Antes e depois: colocar “Resultados podem variar” na descrição." },
];

export function conferirTexto(texto = "") {
  const achados = [];
  for (const r of R) {
    const m = String(texto).match(r.re);
    if (m) achados.push({ nivel: r.nivel, regra: r.regra, trecho: m[0] });
  }
  return achados;
}

// Sugestão da função do corte na história do vídeo. O Claude corrige quando precisar.
export function sugerirFuncao(texto = "", dur = 0) {
  const t = String(texto).toLowerCase();
  if (!t.trim() || /^\[.*\]$/.test(t.trim())) return "sem-fala";
  const cta = /carrinho|garant[ae]|aproveit|clic|compr[ae]|corre pra/.test(t);
  const gancho = /charmos|velho|cheio de cabelo branco|tenho \d+ anos|marido|totalmente branco|parei de usar|olha a quantidade/.test(t);
  const resultado = /resultado|depois da (primeira|segunda)|segunda lav|olha (a|como).*(diferen|brancos)/.test(t);
  const processo = /vou deixar|embalagem|vamos tentar|esse (aqui )?é o antes|teste|aplic/.test(t);
  if (cta && (gancho || /é isso aqui|foi isso aqui|esse produto/.test(t)) && dur >= 9) return "completo";
  if (cta) return "fim";
  if (resultado) return "resultado";
  if (processo) return "meio";
  if (gancho) return "começo";
  return "meio";
}

export const FUNCOES = ["começo", "meio", "resultado", "fim", "completo", "sem-fala"];
