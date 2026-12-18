"""Serve the reviewed static bundle with the local, token-protected Qwen backend."""

import os
import secrets
import shutil
import socket
import subprocess
import time
from pathlib import Path

import uvicorn

from . import model

ROOT = Path(__file__).resolve().parent.parent


def check_port(port):
    with socket.socket() as sock:
        try:
            sock.bind(("127.0.0.1", port))
        except OSError as exc:
            raise SystemExit(
                f"Local port {port} is occupied. Close the previous review instance first."
            ) from exc


def main():
    os.chdir(ROOT)
    if not (ROOT / "dist" / "lab" / "index.html").exists():
        raise SystemExit("Build the portfolio first with npm run build.")
    check_port(8771)
    check_port(18761)
    binary = ROOT / ".models" / "llama" / "llama-server.exe"
    command = str(binary) if binary.exists() else shutil.which("llama-server")
    gguf = ROOT / ".models" / "qwen.gguf"
    if not command or not gguf.is_file():
        raise SystemExit(
            "Missing model or runtime. See orchestra/README.md for the local setup."
        )
    token = secrets.token_urlsafe(32)
    os.environ["ORCHESTRA_TOKEN"] = token
    child = subprocess.Popen(
        [
            command,
            "-m",
            str(gguf),
            "-a",
            model.MODEL,
            "--host",
            "127.0.0.1",
            "--port",
            "18761",
            "--offline",
            "--no-ui",
            "-np",
            "1",
            "-c",
            "8192",
        ],
        env={**os.environ, "LLAMA_API_KEY": token},
    )
    try:
        for _ in range(150):
            if child.poll() is not None:
                raise SystemExit("llama-server did not start")
            if model.ready():
                break
            time.sleep(1)
        else:
            raise SystemExit("Model did not finish loading")
        print(
            "Orchestra AI · http://127.0.0.1:8771/he/lab/  |  http://127.0.0.1:8771/lab/",
            flush=True,
        )
        uvicorn.run("orchestra.api:app", host="127.0.0.1", port=8771, access_log=False)
    finally:
        child.terminate()
        child.wait(timeout=20)


if __name__ == "__main__":
    main()
