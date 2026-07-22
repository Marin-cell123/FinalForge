


import logging
from typing import Optional, Dict
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.services.vault_service import VaultService
from app.services.agent_service import AgentService

logger = logging.getLogger("uvicorn")
router = APIRouter(prefix="/api/will", tags=["Arc Legacy"])

vault_service = VaultService()
agent_service = AgentService()

# 内存字典：用于存储金库地址与遗言内容的映射关系 (key: 小写金库地址 -> value: 遗言文字)
WILL_STORE: Dict[str, str] = {}


class CreateWillRequest(BaseModel):
    owner: str
    beneficiary: str
    executor: Optional[str] = Field(default="0x0000000000000000000000000000000000000000")
    last_will_cid: str
    vault_address: str


class ClaimRequest(BaseModel):
    vault_address: Optional[str] = None
    will_id: Optional[str] = None


@router.post("/create")
async def create_will(request: CreateWillRequest):
    if not request.vault_address or request.vault_address.startswith("0x0000000000000000000000000000000000000000"):
        raise HTTPException(400, "无效金库地址")

    # 1. 将遗言保存到 memory store (统一使用小写地址为 key，避免大小写导致查不到)
    vault_key = request.vault_address.lower()
    WILL_STORE[vault_key] = request.last_will_cid
    logger.info(f"💾 [Will Saved] 金库 {vault_key} 成功记录遗言: '{request.last_will_cid}'")

    state = await vault_service.get_vault_lifecycle_state(request.vault_address)
    return {
        "status": "success",
        "will_id": request.last_will_cid,
        "last_will_cid": request.last_will_cid,
        "vault_address": request.vault_address,
        "lifecycle": state
    }


@router.post("/claim-by-agent")
@router.post("/claim")
async def claim_will(request: Request, req: ClaimRequest):
    target_address = req.vault_address or req.will_id or getattr(request.state, "vault_address", None)

    if not target_address or target_address.startswith("0x0000000000000000000000000000000000000000"):
        raise HTTPException(400, "无效或空的金库地址")

    state = await vault_service.get_vault_lifecycle_state(target_address)
    if not state.get("is_claimable"):
        raise HTTPException(400, "遗产尚未到期、尚未解锁或已被提取")

    # 执行 Agent 提取操作
    result = await agent_service.execute_claim(target_address)

    # 在终端打印 AgentService 返回的原始结构，方便控制台调试
    logger.info(f"🔍 [AgentService Execute Return]: {result}")

    # 多重全兼容提取 Hash
    extracted_tx_hash = None

    if isinstance(result, dict):
        extracted_tx_hash = (
            result.get("tx_hash")
            or result.get("txHash")
            or result.get("transactionHash")
            or result.get("hash")
            or result.get("tx_id")
            or (result.get("data") and isinstance(result["data"], dict) and (result["data"].get("txHash") or result["data"].get("tx_hash")))
            or (result.get("receipt") and isinstance(result["receipt"], dict) and result["receipt"].get("transactionHash"))
        )
    elif hasattr(result, "hex"):
        extracted_tx_hash = result.hex()
    else:
        extracted_tx_hash = getattr(result, "tx_hash", None) or getattr(result, "txHash", None) or getattr(result, "transactionHash", None)

    final_hash = str(extracted_tx_hash) if extracted_tx_hash else None

    # 2. 从 store 中获取该金库的遗言
    vault_key = target_address.lower()
    last_will_msg = WILL_STORE.get(vault_key, "")

    return {
        "success": True,
        "status": "success",
        "message": "遗产已成功由 Agent Wallet 提取并转入受益人账户！",
        "vault_address": target_address,
        "last_will_cid": last_will_msg,  # 👈 核心：将遗言返回给前端
        "will_message": last_will_msg,    # 👈 兼容字段
        "txHash": final_hash,
        "tx_hash": final_hash,
        "lifecycle": state
    }


@router.get("/info/{will_id}")
async def get_will_info(will_id: str):
    state = await vault_service.get_vault_lifecycle_state(will_id)
    
    # 3. 查出真实的遗言文本返回给前端，而不是返回 0x 地址
    vault_key = will_id.lower()
    last_will_msg = WILL_STORE.get(vault_key, "")

    return {
        "will_id": will_id, 
        "vault_address": will_id, 
        "last_will_cid": last_will_msg,  # 👈 修正：返回真实遗言文本
        "will_message": last_will_msg,
        "type": "InheritanceVault",
        **state
    }