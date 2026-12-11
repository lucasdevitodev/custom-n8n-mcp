# Instalar o Estúdio TikTok Shop

Faça tudo você; a pessoa não precisa saber de computador. Avise em uma frase o que está fazendo.

1. **Copie o programa:** a pasta `app` desta skill vai para `~/estudio-tiktok-shop/app` (Windows: `C:\Users\<nome>\estudio-tiktok-shop\app`). Numa atualização, copie por cima: `dados/`, `videos/` e as pastas de entrada ficam fora de `app` e não são apagadas.
   - Mac/Linux: `mkdir -p ~/estudio-tiktok-shop && cp -R "<pasta da skill>/app" ~/estudio-tiktok-shop/`
   - Windows (PowerShell): `New-Item -ItemType Directory -Force "$HOME\estudio-tiktok-shop" | Out-Null; Copy-Item -Recurse -Force "<pasta da skill>\app" "$HOME\estudio-tiktok-shop\"`
   - Os dados ficam ao lado do `app`, em `~/estudio-tiktok-shop/` (`dados/`, `videos/`, `cortes-entrada/`, `vendas-entrada/`). Por isso atualizar o `app` nunca apaga nada.
2. **Ferramentas necessárias:**
   - Node.js 20+: `node -v`. Falta → Mac: `brew install node`; Windows: `winget install OpenJS.NodeJS.LTS`.
   - FFmpeg com libx265 e zscale: `ffmpeg -hide_banner -encoders | grep libx265` e `ffmpeg -hide_banner -filters | grep zscale`. Falta → Mac: `brew install ffmpeg`; Windows: `winget install Gyan.FFmpeg` (a versão “full” já tem os dois).
   - Transcrição: `python3 -m pip install faster-whisper` (sem custo, roda no computador). Alternativa mais rápida: uma chave grátis do Groq (console.groq.com/keys), que **ela** cola em Ajustes, nunca no chat.
   - Se o estúdio de conteúdo do Instagram já está instalado, essas ferramentas já existem.
3. **Google Drive:** ela instala o **Google Drive para computador** (drive.google.com/download) e entra com a conta. Pergunte em qual pasta do Drive ela sobe os cortes e ache o caminho local:
   - Mac: `ls ~/Library/CloudStorage/` (pasta `GoogleDrive-<email>/Meu Drive/...`) ou `/Volumes/GoogleDrive/Meu Drive/...`
   - Windows: geralmente `G:\Meu Drive\...`
   Grave com `node ferramentas/estudio.mjs config '{"pastaDrive":"<caminho>"}'`. Se o Drive estiver no modo “transmitir arquivos”, os vídeos são baixados quando o estúdio os lê; tudo bem. Para ficar mais rápido, ela pode marcar a pasta como “Disponível off-line”.
4. **Abra:** `node ferramentas/abrir.mjs`. O estúdio fica no ar enquanto o computador estiver ligado. Ela também pode abrir com dois cliques em `Abrir Estudio TikTok.command` (Mac) ou `.cmd` (Windows).
5. **Ideias iniciais:** se existir um arquivo em `app/dados-iniciais/`, depois que o estúdio terminar de achar os cortes (`estado` → `cortes.total` > 0), importe com `node ferramentas/estudio.mjs importar dados-iniciais/<arquivo>.json`. Ele traz o produto, a função de cada corte e as combinações já aprovadas.
6. **Teste:** `estado` deve mostrar os cortes. Mostre o Painel e explique em 4 linhas: sobe no Drive → o estúdio lê sozinho → Claude analisa e sugere → você aprova → baixa e posta.

## Problemas comuns

- **“Não achei o programa ffmpeg”**: instale o FFmpeg (passo 2) e abra o estúdio de novo.
- **Corte com erro “Sem transcrição”**: falta o faster-whisper ou a chave do Groq. Depois de instalar, na tela, abra o corte e clique em “Ler de novo”.
- **Montagem com erro**: a montagem automática pausa sozinha. Leia o erro no cartão do vídeo, resolva e clique em “Montar agora”.
- **Cortes não aparecem**: confira o caminho em Ajustes (o Drive precisa estar aberto e sincronizado). “Procurar cortes novos agora” no Painel força a busca.
- **Mudou de computador**: copie a pasta `~/estudio-tiktok-shop` inteira.
