# WhisperX SRT Studio (Cloudflare Pages + Servidor GPU na Nuvem)

Site pronto para enviar ao GitHub e hospedar na **Cloudflare Pages**, com suporte a legendas `.srt` sincronizadas pelo **WhisperX** em:
- **Português (Brasil)** (`pt`)
- **Inglês** (`en`)
- **Espanhol** (`es`)

Inclui também a opção **Destacar palavra ativa** (`--highlight_words True`) e **Refinar com Gemini** (corrige pontuação e nomes mantendo os timestamps exatos do WhisperX).

---

## Estrutura do Projeto

- `public/index.html` — Site completo (sem build, pronto para Cloudflare Pages).
- `functions/api/transcribe.js` — Cloudflare Pages Function que faz proxy seguro para o seu servidor GPU.
- `backend/app.py` — API FastAPI com WhisperX (`large-v3`, `large-v3-turbo`, `medium`) + alinhamento forçado (`wav2vec2`) + Gemini opcional.
- `backend/modal_app.py` — Deploy serverless com GPU na **Modal** (os modelos ficam salvos em cache, sem esperar instalação como no Google Colab).
- `backend/Dockerfile` — Para rodar em Hugging Face Spaces (GPU), RunPod ou VPS com GPU.

---

## Passo 1 — Subir o Site na Cloudflare Pages (via GitHub)

1. Crie um repositório no GitHub e envie todos os arquivos desta pasta.
2. No painel da **Cloudflare** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Selecione o repositório e configure:
   - **Build command:** *(deixe em branco)*
   - **Build output directory:** `public`
4. Clique em **Save and Deploy**.

---

## Passo 2 — Subir o Backend WhisperX na Nuvem (Rápido, sem Colab)

> A Cloudflare Pages hospeda o site e o proxy `/api/transcribe`, mas o modelo `whisperx large-v3` precisa de Python + GPU. Usando **Modal** (serverless GPU), o modelo fica em cache e responde em segundos.

1. Crie uma conta gratuita em [modal.com](https://modal.com) e instale a CLI no seu PC:
   ```bash
   pip install modal
   modal setup
   ```
2. Dentro da pasta `backend/`, faça o deploy:
   ```bash
   cd backend
   modal deploy modal_app.py
   ```
3. Copie a URL gerada pela Modal (ex.: `https://seu-usuario--whisperx-srt-api-fastapi-app.modal.run`).
4. Na **Cloudflare Pages** → **Settings** → **Environment variables**, adicione:
   - **Variable name:** `WHISPERX_BACKEND_URL`
   - **Value:** `https://seu-usuario--whisperx-srt-api-fastapi-app.modal.run`
5. (Opcional) Se quiser ativar o refinamento com Gemini no backend, adicione a variável `GEMINI_API_KEY` nas secrets da Modal ou do seu container Docker.
6. Faça um **Retry deployment** na Cloudflare Pages e pronto: qualquer pessoa acessa o site, sobe o áudio e baixa o `.srt` direto pelo navegador!
