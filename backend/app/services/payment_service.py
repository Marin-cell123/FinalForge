import logging

logger = logging.getLogger("uvicorn")


class PaymentService:
    @staticmethod
    async def create_will_payment(owner: str, beneficiary: str, will_id: str) -> dict:
        logger.info(f"📝 [PAYMENT] Syncing new will payment record | Owner: {owner} | Beneficiary: {beneficiary} | WillID: {will_id}")
        return {
            "id": will_id,
            "owner": owner,
            "beneficiary": beneficiary,
            "status": "ACTIVE_ON_CHAIN",
            "message": "Synced to on-chain vault"
        }

    @staticmethod
    async def verify_will_payment(will_id: str) -> bool:
        from app.services.vault_service import VaultService
        
        vault_service = VaultService()
        vault_address = await vault_service.get_vault_address(will_id)
        
        if vault_address and vault_address != "0x0000000000000000000000000000000000000000":
            logger.info(f"✅ [ON-CHAIN_VERIFY] Will {will_id} is active | Vault: {vault_address}")
            return True
        
        logger.warning(f"⚠️ [ON-CHAIN_VERIFY] Will {will_id} is not active")
        return False