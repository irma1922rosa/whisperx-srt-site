# WhisperX SRT Studio (Cloudflare Pages + Replicate)

Site pronto para enviar ao GitHub e hospedar na **Cloudflare Pages**, rodando **WhisperX `large-v3` com alinhamento palavra-por-palavra (`align_output: true`)** direto pela API da **Replicate** (GPU A100, sem precisar subir servidor Python próprio).

Suporta legendas `.srt` em:
- **Português (Brasil)** (`pt`)
- **Inglês** (`en`)
- **Espanhol** (`es`)

Inclui também **Destacar palavra ativa** (`--highlight_words True`) e **Refinar texto com Gemini**.

---

## Como colocar no ar (sem servidor próprio)

1. Crie uma conta na [Replicate](https://replicate.com) e gere um **API Token** (`r8_...`).
2. Suba este projeto para o GitHub e conecte na **Cloudflare Pages** com:
   - **Build command:** *(em branco)*
   - **Build output directory:** `public`
3. Depois do deploy, você tem duas opções:
   - **Opção A (para todos os visitantes usarem sem digitar nada):** na Cloudflare Pages, vá em **Settings → Variables and Secrets → Add**, adicione `REPLICATE_API_TOKEN` (e opcionalmente `GEMINI_API_KEY`) e faça **Retry deployment**.
   - **Opção B (sem editar nada na Cloudflare):** abra o site publicado, clique em **API / Servidor** no canto superior direito e cole seu token `r8_...` lá.
