import os
from pathlib import Path
from pydantic_settings import BaseSettings
from dotenv import load_dotenv

CURRENT_DIR = Path.cwd()
ENV_PATH = CURRENT_DIR / ".env" if (CURRENT_DIR / ".env").exists() else CURRENT_DIR.parent / ".env"

load_dotenv(dotenv_path=ENV_PATH, override=True)


class Settings(BaseSettings):
    APP_NAME: str = "FinalForge"
    PROJECT_NAME: str = "FinalForge"

    ARC_TESTNET_RPC: str = "https://rpc.testnet.arc.network"
    CHAIN_ID: int = 5042002

    FACTORY_ADDRESS: str = "0xebCbA52b42Faa0523142Fa08988c217E4fbCc756"
    USDC_CONTRACT_ADDRESS: str = "0x3600000000000000000000000000000000000000"

    CIRCLE_API_KEY: str = ""
    CIRCLE_ENTITY_SECRET: str = ""
    CIRCLE_WALLET_SET_ID: str = ""
    CIRCLE_AGENT_WALLET_ID: str = ""
    CIRCLE_AGENT_ADDRESS: str = ""

    DEEPSEEK_API_KEY: str = ""

    DEFAULT_HEARTBEAT_DAYS: int = 30
    DAILY_FEE_USDC: float = 0.01

    class Config:
        env_file = ENV_PATH
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "ignore"


settings = Settings()

print(f"📌 [Config Debug] Loaded .env Path: {ENV_PATH}")
print(f"📌 [Config Debug] Loaded Agent Wallet ID: '{settings.CIRCLE_AGENT_WALLET_ID}'")