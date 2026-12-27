"""Utilidades de FFmpeg: sondagem e conversão. Nada sai da máquina."""
from __future__ import annotations

import contextlib
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path


class MediaError(RuntimeError):
    """Arquivo de mídia ilegível ou FFmpeg com erro."""


def tool(name: str) -> str:
    """FFmpeg do projeto (bin/ffmpeg) quando existir; senão, o do sistema."""
    local = Path(__file__).resolve().parents[2] / "bin" / "ffmpeg" / (name + (".exe" if os.name == "nt" else ""))
    found = str(local) if local.exists() else shutil.which(name)
    if not found and name == "ffmpeg":
        with contextlib.suppress(ImportError, RuntimeError):
            import imageio_ffmpeg  # traz um ffmpeg pronto, num arquivo só

            found = imageio_ffmpeg.get_ffmpeg_exe()
    if not found:
        raise MediaError(f"{name} não encontrado. Rode o instalador novamente.")
    return found


def run_ffmpeg(*args: str, timeout: int = 1800) -> None:
    result = subprocess.run(
        [tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args],
        capture_output=True,
        timeout=timeout,
    )
    if result.returncode:
        raise MediaError(result.stderr.decode("utf-8", "replace").strip()[-600:] or "falha no FFmpeg")


@dataclass
class MediaInfo:
    duration: float
    width: int
    height: int
    fps: float
    has_audio: bool


def probe(path: Path) -> MediaInfo:
    """Lê o que o próprio FFmpeg diz do arquivo: assim o estúdio não precisa do ffprobe."""
    done = subprocess.run([tool("ffmpeg"), "-hide_banner", "-nostdin", "-i", str(path)], capture_output=True, timeout=60)
    text = done.stderr.decode("utf-8", "replace")
    if "Input #0" not in text:
        raise MediaError("o arquivo gravado não pôde ser lido")
    video = next((line for line in text.splitlines() if re.search(r"Stream #.*Video:", line)), "")
    size = re.search(r"\b(\d{2,5})x(\d{2,5})\b", video)
    rate = re.search(r"([\d.]+)(k?) fps", video)
    # WebM do navegador costuma vir sem duração no cabeçalho.
    clock = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text)
    duration = sum(float(v) * unit for v, unit in zip(clock.groups(), (3600, 60, 1), strict=True)) if clock else 0.0
    return MediaInfo(
        duration,
        int(size[1]) if size else 0,
        int(size[2]) if size else 0,
        float(rate[1]) * (1000 if rate[2] else 1) if rate else 0.0,
        bool(re.search(r"Stream #.*Audio:", text)),
    )


def to_mp4(source: Path, target: Path, fps: int = 25, max_height: int = 1080) -> None:
    """Quadros constantes (o MuseTalk exige 25 FPS) e cor padrão."""
    run_ffmpeg(
        "-i", str(source),
        "-vf", f"fps={fps},scale=-2:'min({max_height},ih)':flags=lanczos,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
        "-c:a", "aac", "-b:a", "160k", str(target),
    )  # fmt: skip


def cut(source: Path, target: Path, start: float, seconds: float, max_height: int) -> None:
    run_ffmpeg(
        "-ss", f"{start:.3f}", "-i", str(source), "-t", f"{seconds:.3f}", "-an",
        "-vf", f"scale=-2:'min({max_height},ih)':flags=lanczos,format=yuv420p",
        "-r", "25", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", str(target),
    )  # fmt: skip


def to_wav(source: Path, target: Path, sample_rate: int) -> None:
    run_ffmpeg("-i", str(source), "-vn", "-ac", "1", "-ar", str(sample_rate), "-c:a", "pcm_s16le", str(target))
