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

function segmentsToSrt(segments, highlightWords, maxLineWidth) {
  const blocks = [];
  let idx = 1;

  for (const seg of segments || []) {
    const words = Array.isArray(seg.words) ? seg.words.filter((w) => w.word && typeof w.start === 'number' && typeof w.end === 'number') : [];

    if (highlightWords && words.length > 0) {
      // Group words into lines up to maxLineWidth and highlight the active word
      let lineWords = [];
      let lineLen = 0;
      const lines = [];

      for (const w of words) {
        const wText = w.word.trim();
        if (lineLen > 0 && lineLen + 1 + wText.length > maxLineWidth) {
          lines.push(lineWords);
          lineWords = [w];
          lineLen = wText.length;
        } else {
          lineWords.push(w);
          lineLen += (lineLen > 0 ? 1 : 0) + wText.length;
        }
      }
      if (lineWords.length > 0) lines.push(lineWords);

      for (const line of lines) {
        for (let i = 0; i < line.length; i++) {
          const active = line[i];
          const rendered = line
            .map((w, j) => (j === i ? `<u>${w.word.trim()}</u>` : w.word.trim()))
            .join(' ');
          blocks.push(
            `${idx++}\n${formatSrtTime(active.start)} --> ${formatSrtTime(active.end)}\n${rendered}`
          );
        }
      }
    } else {
      const start = typeof seg.start === 'number' ? seg.start : 0;
      const end = typeof seg.end === 'number' ? seg.end : start + 2;
      const text = (seg.text || '').trim();
      if (!text) continue;
      blocks.push(`${idx++}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}`);
    }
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
  const hasReplicate = Boolean((env.REPLICATE_API_TOKEN || '').trim());
  const hasCustomBackend = Boolean((env.WHISPERX_BACKEND_URL || '').trim());
  return new Response(
    JSON.stringify({
      ok: hasReplicate || hasCustomBackend,
      provider: hasReplicate ? 'replicate' : hasCustomBackend ? 'custom' : 'none'
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

export async function onRequestPost({ request, env }) {
  const formData = await request.formData();
  const customBackend = (env.WHISPERX_BACKEND_URL || '').replace(/\/+$/, '');

  // If user configured a custom GPU backend URL, proxy directly to it
  if (customBackend && !(formData.get('replicate_token') || '').trim()) {
    const resp = await fetch(`${customBackend}/transcribe`, {
      method: 'POST',
      body: formData
    });
    return new Response(resp.body, {
      status: resp.status,
      headers: {
        'Content-Type': resp.headers.get('content-type') || 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  }

  const replicateToken =
    (formData.get('replicate_token') || '').toString().trim() ||
    (env.REPLICATE_API_TOKEN || '').trim();

  if (!replicateToken) {
    return new Response(
      JSON.stringify({
        error:
          'Token da Replicate não encontrado. Informe seu Replicate API Token no botão "Servidor" ou configure REPLICATE_API_TOKEN na Cloudflare.'
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return new Response(JSON.stringify({ error: 'Arquivo de áudio não enviado.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const language = (formData.get('language') || 'pt').toString().trim().toLowerCase();
  const highlightWords =
    (formData.get('highlight_words') || 'false').toString().toLowerCase() === 'true';
  const maxLineWidth = parseInt((formData.get('max_line_width') || '42').toString(), 10) || 42;
  const refineGemini =
    (formData.get('refine_with_gemini') || 'false').toString().toLowerCase() === 'true';

  // 1. Upload audio to Replicate Files API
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
  if (!audioUrl) {
    return new Response(
      JSON.stringify({ error: 'Replicate não retornou URL do arquivo.' }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // 2. Create WhisperX prediction on Replicate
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
      JSON.stringify({ error: `Erro ao iniciar WhisperX na Replicate: ${errText}` }),
      { status: predResp.status, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let prediction = await predResp.json();

  // 3. Poll if not yet finished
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
      JSON.stringify({
        error: prediction.error || `Transcrição terminou com status: ${prediction.status}`
      }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const segments = prediction.output?.segments || [];
  let srt = segmentsToSrt(segments, highlightWords, maxLineWidth);

  if (refineGemini) {
    const geminiKey =
      (formData.get('gemini_api_key') || '').toString().trim() ||
      (env.GEMINI_API_KEY || '').trim();
    srt = await refineWithGemini(srt, language, geminiKey);
  }

  return new Response(
    JSON.stringify({
      srt,
      language: prediction.output?.detected_language || language,
      provider: 'replicate-whisperx'
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    }
  );
}
