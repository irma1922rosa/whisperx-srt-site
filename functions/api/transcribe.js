const REPLICATE_WHISPERX_VERSION =
  '655845d6190ef70573c669245f245892cd039df4b880a1e3a65852c09252f5cc';

function formatSrtTime(seconds) {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(msTotal / 3600000);
  const minutes = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    ',' +
    String(ms).padStart(3, '0')
  );
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function vttToSrt(vttText) {
  const lines = (vttText || '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let idx = 1;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('-->')) {
      const timeLine = line.replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2')
        .replace(/^(\d{2}:\d{2})\.(\d{3})/g, '00:$1,$2')
        .replace(/-->\s*(\d{2}:\d{2})\.(\d{3})/g, '--> 00:$1,$2');
      i++;
      const textLines = [];
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].trim());
        i++;
      }
      if (textLines.length > 0) {
        blocks.push(`${idx++}\n${timeLine}\n${textLines.join('\n')}`);
      }
    }
    i++;
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

function wordsToHighlightedSrt(words, maxLineWidth) {
  const valid = (words || []).filter(
    (w) => (w.word || w.text) && typeof w.start === 'number' && typeof w.end === 'number'
  );
  if (!valid.length) return '';

  const blocks = [];
  let idx = 1;
  let lineWords = [];
  let lineLen = 0;
  const lines = [];

  for (const w of valid) {
    const wText = (w.word || w.text || '').trim();
    if (!wText) continue;
    if (lineLen > 0 && lineLen + 1 + wText.length > maxLineWidth) {
      lines.push(lineWords);
      lineWords = [{ ...w, word: wText }];
      lineLen = wText.length;
    } else {
      lineWords.push({ ...w, word: wText });
      lineLen += (lineLen > 0 ? 1 : 0) + wText.length;
    }
  }
  if (lineWords.length > 0) lines.push(lineWords);

  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const active = line[i];
      const rendered = line
        .map((w, j) => (j === i ? `<u>${w.word}</u>` : w.word))
        .join(' ');
      blocks.push(
        `${idx++}\n${formatSrtTime(active.start)} --> ${formatSrtTime(active.end)}\n${rendered}`
      );
    }
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

function segmentsToSrt(segments, words, highlightWords, maxLineWidth) {
  if (highlightWords) {
    const allWords = [];
    for (const seg of segments || []) {
      if (Array.isArray(seg.words) && seg.words.length) {
        allWords.push(...seg.words);
      }
    }
    const sourceWords = allWords.length ? allWords : words || [];
    const highlighted = wordsToHighlightedSrt(sourceWords, maxLineWidth);
    if (highlighted) return highlighted;
  }

  const blocks = [];
  let idx = 1;
  for (const seg of segments || []) {
    const start = typeof seg.start === 'number' ? seg.start : 0;
    const end = typeof seg.end === 'number' ? seg.end : start + 2;
    const text = (seg.text || '').trim();
    if (!text) continue;
    blocks.push(`${idx++}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}`);
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

async function refineWithGemini(srtText, language, apiKey) {
  if (!apiKey || !srtText.trim()) return srtText;
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text:
                    `Revise apenas a ortografia, acentuação e pontuação deste arquivo .SRT no idioma "${language}". ` +
                    `MANTENHA exatamente os mesmos números de bloco, timestamps (HH:MM:SS,mmm --> HH:MM:SS,mmm) e tags <u>...</u>. ` +
                    `Retorne somente o conteúdo .SRT final, sem crases nem explicações.\n\n${srtText}`
                }
              ]
            }
          ]
        })
      }
    );
    if (!resp.ok) return srtText;
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    if (text.includes('-->')) return text + '\n';
  } catch (e) {}
  return srtText;
}

export async function onRequestGet({ env }) {
  return new Response(
    JSON.stringify({
      ok: true,
      cloudflare_ai: Boolean(env.AI),
      groq_env: Boolean((env.GROQ_API_KEY || '').trim()),
      replicate_env: Boolean((env.REPLICATE_API_TOKEN || '').trim()),
      custom_backend: Boolean((env.WHISPERX_BACKEND_URL || '').trim())
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

export async function onRequestPost({ request, env }) {
  const formData = await request.formData();
  const provider = (formData.get('provider') || 'groq').toString().trim().toLowerCase();
  const language = (formData.get('language') || 'pt').toString().trim().toLowerCase();
  const model = (formData.get('model') || 'whisper-large-v3').toString().trim();
  const highlightWords =
    (formData.get('highlight_words') || 'false').toString().toLowerCase() === 'true';
  const maxLineWidth = parseInt((formData.get('max_line_width') || '42').toString(), 10) || 42;
  const refineGemini =
    (formData.get('refine_with_gemini') || 'false').toString().toLowerCase() === 'true';

  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return new Response(JSON.stringify({ error: 'Arquivo de áudio não enviado.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  let srt = '';

  // 1. CLOUDFLARE WORKERS AI (Free tier: 10,000 Neurons/day)
  if (provider === 'cloudflare') {
    if (!env.AI) {
      return new Response(
        JSON.stringify({
          error:
            'Binding "AI" não configurado. Na Cloudflare Pages, vá em Settings → Bindings → Add → Workers AI com o nome "AI".'
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const buffer = await file.arrayBuffer();
    const base64Audio = arrayBufferToBase64(buffer);

    const aiResp = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
      audio: base64Audio,
      language,
      task: 'transcribe'
    });

    if (Array.isArray(aiResp?.segments) && aiResp.segments.length > 0) {
      srt = segmentsToSrt(aiResp.segments, aiResp.words || [], highlightWords, maxLineWidth);
    } else if (aiResp?.vtt) {
      srt = vttToSrt(aiResp.vtt);
    } else if (aiResp?.text) {
      srt = `1\n00:00:00,000 --> 00:00:10,000\n${aiResp.text.trim()}\n`;
    } else {
      return new Response(
        JSON.stringify({ error: 'Cloudflare Workers AI não retornou segmentos de legenda.' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }
  // 2. GROQ API (Free tier, no credit card, ultra fast)
  else if (provider === 'groq') {
    const groqKey =
      (formData.get('groq_api_key') || '').toString().trim() ||
      (env.GROQ_API_KEY || '').trim();

    if (!groqKey) {
      return new Response(
        JSON.stringify({
          error:
            'Chave da Groq não informada. Crie uma grátis em console.groq.com e cole em "API / Provedor".'
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const groqModel =
      model === 'whisper-large-v3-turbo' ? 'whisper-large-v3-turbo' : 'whisper-large-v3';

    const groqForm = new FormData();
    groqForm.append('file', file, file.name || 'audio.mp3');
    groqForm.append('model', groqModel);
    groqForm.append('language', language);
    groqForm.append('response_format', 'verbose_json');
    groqForm.append('timestamp_granularities[]', 'segment');
    groqForm.append('timestamp_granularities[]', 'word');

    const groqResp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: groqForm
    });

    if (!groqResp.ok) {
      const errText = await groqResp.text();
      return new Response(
        JSON.stringify({ error: `Erro na Groq API (${groqResp.status}): ${errText}` }),
        { status: groqResp.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const groqData = await groqResp.json();
    srt = segmentsToSrt(
      groqData.segments || [],
      groqData.words || [],
      highlightWords,
      maxLineWidth
    );
  }
  // 3. REPLICATE WHISPERX (Paid GPU A100)
  else if (provider === 'replicate') {
    const replicateToken =
      (formData.get('replicate_token') || '').toString().trim() ||
      (env.REPLICATE_API_TOKEN || '').trim();

    if (!replicateToken) {
      return new Response(
        JSON.stringify({ error: 'Token da Replicate não informado.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const uploadForm = new FormData();
    uploadForm.append('content', file, file.name || 'audio.mp3');
    const fileResp = await fetch('https://api.replicate.com/v1/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${replicateToken}` },
      body: uploadForm
    });

    if (!fileResp.ok) {
      const errText = await fileResp.text();
      return new Response(
        JSON.stringify({ error: `Falha ao enviar áudio para Replicate: ${errText}` }),
        { status: fileResp.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const fileJson = await fileResp.json();
    const audioUrl = fileJson?.urls?.get;

    const predResp = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${replicateToken}`,
        'Content-Type': 'application/json',
        Prefer: 'wait=55'
      },
      body: JSON.stringify({
        version: REPLICATE_WHISPERX_VERSION,
        input: {
          audio_file: audioUrl,
          language,
          align_output: true,
          batch_size: 64,
          temperature: 0
        }
      })
    });

    if (!predResp.ok) {
      const errText = await predResp.text();
      return new Response(
        JSON.stringify({ error: `Erro ao iniciar Replicate: ${errText}` }),
        { status: predResp.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    let prediction = await predResp.json();
    let attempts = 0;
    while (
      prediction.status !== 'succeeded' &&
      prediction.status !== 'failed' &&
      prediction.status !== 'canceled' &&
      attempts < 35
    ) {
      await new Promise((r) => setTimeout(r, 2000));
      const pollResp = await fetch(prediction.urls.get, {
        headers: { Authorization: `Bearer ${replicateToken}` }
      });
      prediction = await pollResp.json();
      attempts++;
    }

    if (prediction.status !== 'succeeded') {
      return new Response(
        JSON.stringify({ error: prediction.error || `Status Replicate: ${prediction.status}` }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      );
    }

    srt = segmentsToSrt(prediction.output?.segments || [], [], highlightWords, maxLineWidth);
  }
  // 4. CUSTOM BACKEND (Modal / Docker)
  else if (provider === 'custom' && env.WHISPERX_BACKEND_URL) {
    const backend = env.WHISPERX_BACKEND_URL.replace(/\/+$/, '');
    const resp = await fetch(`${backend}/transcribe`, { method: 'POST', body: formData });
    return new Response(resp.body, {
      status: resp.status,
      headers: {
        'Content-Type': resp.headers.get('content-type') || 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } else {
    return new Response(JSON.stringify({ error: `Provedor desconhecido: ${provider}` }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (refineGemini) {
    const geminiKey =
      (formData.get('gemini_api_key') || '').toString().trim() ||
      (env.GEMINI_API_KEY || '').trim();
    srt = await refineWithGemini(srt, language, geminiKey);
  }

  return new Response(
    JSON.stringify({ srt, language, provider }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    }
  );
}
