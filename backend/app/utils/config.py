import os
import uuid
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / "data"
CONFIG_DIR = BASE_DIR / "configs"


def get_data_dir() -> Path:
    return DATA_DIR


def get_config_dir() -> Path:
    return CONFIG_DIR


def ensure_directories() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)


def generate_id(prefix: str = "sim") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"
