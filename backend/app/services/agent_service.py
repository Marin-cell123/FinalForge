import os
import uuid
import logging
import asyncio
from typing import Dict, Any, Optional
from dotenv import load_dotenv

from web3 import Web3
from circle.web3 import utils
from circle.web3.developer_controlled_wallets import (
    TransactionsApi,
    TransactionState,
    ApiException,
    CreateContractExecutionTransactionForDeveloperRequest
)

load_dotenv()
logger = logging.getLogger("uvicorn")


class AgentService:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._initialized = False
        return cls._instance

    def __init__(self):
        if self._initialized:
            return
        self._initialized = True

        self.wallet_id = os.getenv("CIRCLE_AGENT_WALLET_ID")
        self.blockchain = "ARC-TESTNET"
        self.rpc_url = os.getenv("RPC_URL", "https://rpc.arc.network")

        if not self.wallet_id:
            raise ValueError("CIRCLE_AGENT_WALLET_ID is not configured")

        self.w3 = Web3(Web3.HTTPProvider(self.rpc_url))

        self.client = utils.init_developer_controlled_wallets_client(
            api_key=os.getenv("CIRCLE_API_KEY"),
            entity_secret=os.getenv("CIRCLE_ENTITY_SECRET")
        )

    def _sync_execute_claim(self, vault_address: str):
        tx_api = TransactionsApi(self.client)
        
        request = CreateContractExecutionTransactionForDeveloperRequest(
            wallet_id=self.wallet_id,
            blockchain=self.blockchain,
            contract_address=Web3.to_checksum_address(vault_address),
            abi_function_signature="claim()",
            abi_parameters=[],
            idempotency_key=str(uuid.uuid4()),
            fee_level="MEDIUM"
        )
        return tx_api.create_developer_transaction_contract_execution(request)

    def _sync_get_transaction(self, circle_tx_id: str):
        tx_api = TransactionsApi(self.client)
        response = tx_api.get_transaction(circle_tx_id)
        return getattr(response, "data", response)

    def get_latest_tx_hash_from_chain(self, vault_address: str) -> Optional[str]:
        try:
            checksum_vault = Web3.to_checksum_address(vault_address)
            current_block = self.w3.eth.block_number
            
            logs = self.w3.eth.get_logs({
                'fromBlock': max(0, current_block - 15),
                'toBlock': 'latest',
                'address': checksum_vault
            })
            
            if logs:
                latest_log = logs[-1]
                tx_hash = latest_log['transactionHash'].hex()
                if not tx_hash.startswith("0x"):
                    tx_hash = "0x" + tx_hash
                return tx_hash
        except Exception as e:
            logger.debug(f"🔍 On-chain log search yielded no records: {e}")
        return None

    async def _wait_for_tx_complete(
        self,
        circle_tx_id: str,
        vault_address: str,
        timeout: int = 60,
        interval: int = 3,
    ) -> Dict[str, Any]:
        elapsed = 0

        while elapsed < timeout:
            logger.info(f"⏳ [POLLING] Awaiting claim transaction on-chain... Vault: {vault_address[:10]}... ({elapsed}s/{timeout}s)")

            chain_tx_hash = await asyncio.to_thread(self.get_latest_tx_hash_from_chain, vault_address)
            if chain_tx_hash:
                logger.info(f"⚡ [ON-CHAIN FOUND] Captured latest transaction from chain! Hash: {chain_tx_hash}")
                return {
                    "status": "COMPLETE",
                    "tx_hash": chain_tx_hash
                }

            try:
                tx_data = await asyncio.to_thread(self._sync_get_transaction, circle_tx_id)
                tx_obj = getattr(tx_data, "transaction", tx_data)
                
                state = getattr(tx_obj, "state", None)
                tx_hash = getattr(tx_obj, "tx_hash", None) or getattr(tx_obj, "txHash", None)

                logger.info(f"🔍 [CIRCLE_STATUS] State: {state} | Hash: {tx_hash}")

                is_complete = (
                    state == TransactionState.COMPLETE 
                    or str(state).upper().endswith("COMPLETE")
                )
                if is_complete and tx_hash:
                    logger.info(f"✅ [CIRCLE READY] Transaction confirmed by Circle! Hash: {tx_hash}")
                    return {
                        "status": str(state),
                        "tx_hash": str(tx_hash)
                    }
            except Exception as e:
                logger.warning(f"⚠️ Transient error querying Circle API: {e}")

            await asyncio.sleep(interval)
            elapsed += interval

        raise TimeoutError(f"Timed out waiting for vault transaction on-chain ({timeout}s)")

    async def execute_claim(self, vault_address: str) -> Dict[str, Any]:
        logger.info(f"🤖 [CIRCLE_AGENT] Executing claim() on vault -> {vault_address}")

        try:
            response = await asyncio.to_thread(self._sync_execute_claim, vault_address)
            tx_data = getattr(response, "data", response)
            circle_tx_id = getattr(tx_data, "id", None)
            state = getattr(tx_data, "state", "INITIATED")
            tx_hash = getattr(tx_data, "tx_hash", getattr(tx_data, "txHash", None))

            logger.info(f"🚀 [CIRCLE_CREATED] ID: {circle_tx_id} | State: {state}")

            if tx_hash:
                return {
                    "success": True,
                    "circle_tx_id": circle_tx_id,
                    "tx_hash": str(tx_hash),
                    "status": str(state)
                }

            logger.info("⌛ Listening for on-chain events and Circle status...")
            poll_result = await self._wait_for_tx_complete(
                circle_tx_id=circle_tx_id,
                vault_address=vault_address,
                timeout=60,
                interval=3
            )

            return {
                "success": True,
                "circle_tx_id": circle_tx_id,
                "tx_hash": poll_result["tx_hash"],
                "status": poll_result["status"]
            }

        except TimeoutError as e:
            logger.error(f"❌ Transaction polling timeout: {e}")
            return {
                "success": False,
                "error": "Transaction timeout waiting for execution"
            }
        except ApiException as e:
            logger.error(f"❌ Circle API Error: {getattr(e, 'body', e)}")
            raise
        except Exception as e:
            logger.error(f"❌ Agent claim execution failed: {e}", exc_info=True)
            raise