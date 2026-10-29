"""图片通用处理：解码、缩放压缩、编码。

模型统一按原生多模态接收图片（不支持图片的模型由接口报错并提示），这里只负责把图片
压到模型接口可接受的尺寸。来源可以是 data URL，或主程序内网路径（MAIN_SERVER_URL 拼接）。
"""

import asyncio
import base64
import logging
from io import BytesIO
from typing import Optional, Tuple
from urllib.parse import urlsplit

import httpx
from PIL import Image

from helper.config import MAIN_SERVER_URL

logger = logging.getLogger(__name__)

MAX_SIDE = 2048
MAX_BYTES = 5 * 1024 * 1024
FETCH_TIMEOUT = 15

_MIME_EXT = {
    "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png",
    "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp",
}


def decode_data_url(data_url: str) -> Tuple[bytes, str]:
    if not data_url.startswith("data:") or "," not in data_url:
        raise ValueError("Invalid data URL")
    header, b64 = data_url.split(",", 1)
    mime = header.split(";")[0].removeprefix("data:")
    return base64.b64decode(b64), _MIME_EXT.get(mime, "jpg")


def compress(image_bytes: bytes, max_side: int = MAX_SIDE, max_bytes: int = MAX_BYTES, quality: int = 85) -> bytes:
    """缩放到 max_side 内并转 JPEG；仍超限则逐步降质量。失败时原样返回。"""
    try:
        img = Image.open(BytesIO(image_bytes))
        if img.mode in ("RGBA", "P", "LA"):
            if img.mode == "P":
                img = img.convert("RGBA")
            background = Image.new("RGB", img.size, (255, 255, 255))
            background.paste(img, mask=img.split()[-1])
            img = background
        elif img.mode != "RGB":
            img = img.convert("RGB")
        width, height = img.size
        if width > max_side or height > max_side:
            ratio = min(max_side / width, max_side / height)
            img = img.resize((int(width * ratio), int(height * ratio)), Image.Resampling.LANCZOS)
        while True:
            out = BytesIO()
            img.save(out, format="JPEG", quality=quality, optimize=True)
            data = out.getvalue()
            if len(data) <= max_bytes or quality <= 25:
                return data
            quality -= 10
    except Exception as e:  # noqa: BLE001
        logger.warning("图片压缩失败，按原图发送：%s", e)
        return image_bytes


def to_data_url(image_bytes: bytes) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(image_bytes).decode()


async def load_image(src: str, token: str = "") -> Optional[str]:
    """data URL / 主程序路径（或主程序 URL） → 压缩后的 JPEG data URL；取不到返回 None。"""
    try:
        if src.startswith("data:"):
            raw, _ = decode_data_url(src)
        else:
            # 只从主程序内网取图（外部 URL 仅取其路径部分），避免被用来探测任意地址
            path = urlsplit(src)._replace(scheme="", netloc="").geturl() if src.startswith(("http://", "https://")) else src
            url = MAIN_SERVER_URL.rstrip("/") + "/" + path.lstrip("/")
            headers = {"token": token} if token else {}
            async with httpx.AsyncClient(timeout=FETCH_TIMEOUT) as client:
                resp = await client.get(url, headers=headers)
                resp.raise_for_status()
                raw = resp.content
        data = await asyncio.to_thread(compress, raw)
        return to_data_url(data)
    except Exception as e:  # noqa: BLE001
        logger.warning("图片加载失败 %s：%s", src[:80], e)
        return None
