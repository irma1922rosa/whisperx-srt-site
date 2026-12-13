import modal

app = modal.App("whisperx-srt-api")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git")
    .pip_install(
        "whisperx",
        "fastapi[standard]",
        "python-multipart",
        "google-genai",
    )
)

volume = modal.Volume.from_name("whisperx-model-cache", create_if_missing=True)


@app.function(
    image=image,
    gpu="T4",
    timeout=600,
    scaledown_window=120,
    volumes={"/root/.cache": volume},
)
@modal.asgi_app()
def fastapi_app():
    from app import app as web_app

    return web_app
