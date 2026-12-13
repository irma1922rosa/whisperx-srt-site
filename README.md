# WhisperX SRT Studio (Cloudflare Pages + Groq Grátis + Cloudflare AI Grátis)

Site pronto para enviar ao GitHub e hospedar na **Cloudflare Pages**, com suporte gratuito a legendas `.srt` em **Português (Brasil)** (`pt`), **Inglês** (`en`) e **Espanhol** (`es`), além de destaque por palavra (`--highlight_words`) e refinamento opcional com Gemini.

---

## Opção 1 — Groq API (Grátis, sem cartão, recomendado)

1. Crie uma chave gratuita em [console.groq.com](https://console.groq.com) (começa com `gsk_...`).
2. Abra o site publicado, clique em **API / Provedor** no topo, cole sua chave `gsk_...` e clique em **Salvar**.
   *(Opcional: para ninguém precisar digitar chave, adicione `GROQ_API_KEY` em **Settings → Variables and Secrets** na Cloudflare Pages e faça **Retry deployment**.)*

---

## Opção 2 — Cloudflare Workers AI (Grátis, 100% dentro da Cloudflare)

1. No painel do projeto na **Cloudflare Pages**, vá em **Settings → Bindings → Add → Workers AI**.
2. Em **Variable name**, digite exatamente **`AI`** e salve.
3. Faça um **Retry deployment** para ativar o binding.
4. No site, selecione **Cloudflare Workers AI (Grátis • Na conta)** em **Motor de Transcrição**.
