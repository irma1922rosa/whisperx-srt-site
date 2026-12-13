export async function onRequestGet({ env }) {
  const backend = (env.WHISPERX_BACKEND_URL || '').replace(/\/+$/, '');
  if (!backend) {
    return new Response(
      JSON.stringify({ ok: false, error: 'WHISPERX_BACKEND_URL não configurada na Cloudflare.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const res = await fetch(`${backend}/health`);
    const text = await res.text();
    return new Response(text, {
      status: res.status,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err.message }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

export async function onRequestPost({ request, env }) {
  const backend = (env.WHISPERX_BACKEND_URL || '').replace(/\/+$/, '');
  if (!backend) {
    return new Response(
      JSON.stringify({
        error: 'Variável WHISPERX_BACKEND_URL não configurada nas Settings da Cloudflare Pages.'
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const targetUrl = `${backend}/transcribe`;
  const headers = new Headers(request.headers);
  headers.delete('host');

  const resp = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: request.body
  });

  const outHeaders = new Headers(resp.headers);
  outHeaders.set('Access-Control-Allow-Origin', '*');

  return new Response(resp.body, {
    status: resp.status,
    headers: outHeaders
  });
}
