from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _load_dotenv() -> None:
    candidates = [
        Path("/opt/hacko/.env"),
        Path(__file__).resolve().parent.parent / ".env",
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
        break


@dataclass(frozen=True)
class Config:
    bot_token: str
    admin_id: int
    mini_app_url: str
    api_base_url: str
    hook_port: int


def load_config() -> Config:
    _load_dotenv()
    token = os.environ.get("BOT_TOKEN", "").strip()
    if not token:
        raise RuntimeError("BOT_TOKEN is not set in environment or .env")
    admin_raw = os.environ.get("ADMIN_TELEGRAM_ID", "0").strip().lstrip("-")
    admin_id = int(admin_raw) if admin_raw.isdigit() else 0
    mini_app_url = os.environ.get("MINI_APP_URL", "").strip()
    api_base_url = os.environ.get("HACKO_API_URL", "http://127.0.0.1:3000").strip().rstrip("/")
    hook_port = int(os.environ.get("BOT_HOOK_PORT", "3001").strip() or "3001")
    return Config(
        bot_token=token,
        admin_id=admin_id,
        mini_app_url=mini_app_url,
        api_base_url=api_base_url,
        hook_port=hook_port,
    )
