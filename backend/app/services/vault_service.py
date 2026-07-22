import logging
import time
from web3 import AsyncWeb3
from app.config import settings

logger = logging.getLogger("uvicorn")

FACTORY_ABI = [
    {"inputs": [{"internalType": "address", "name": "_usdc", "type": "address"}, {"internalType": "address", "name": "_feeRecipient", "type": "address"}, {"internalType": "address", "name": "_defaultExecutor", "type": "address"}], "stateMutability": "nonpayable", "type": "constructor"},
    {"inputs": [{"internalType": "address", "name": "owner", "type": "address"}], "name": "OwnableInvalidOwner", "type": "error"},
    {"inputs": [{"internalType": "address", "name": "account", "type": "address"}], "name": "OwnableUnauthorizedAccount", "type": "error"},
    {"inputs": [{"internalType": "address", "name": "token", "type": "address"}], "name": "SafeERC20FailedOperation", "type": "error"},
    {"anonymous": False, "inputs": [{"indexed": True, "internalType": "address", "name": "previousOwner", "type": "address"}, {"indexed": True, "internalType": "address", "name": "newOwner", "type": "address"}], "name": "OwnershipTransferred", "type": "event"},
    {"anonymous": False, "inputs": [{"indexed": True, "internalType": "address", "name": "vaultAddress", "type": "address"}, {"indexed": True, "internalType": "address", "name": "owner", "type": "address"}, {"indexed": True, "internalType": "address", "name": "beneficiary", "type": "address"}, {"indexed": False, "internalType": "address", "name": "executor", "type": "address"}, {"indexed": False, "internalType": "uint256", "name": "intervalSeconds", "type": "uint256"}, {"indexed": False, "internalType": "uint256", "name": "feePaid", "type": "uint256"}], "name": "VaultCreated", "type": "event"},
    {"inputs": [], "name": "BASE_FEE", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "DAILY_FEE", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "name": "allVaults", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"internalType": "address", "name": "beneficiary", "type": "address"}, {"internalType": "address", "name": "executor", "type": "address"}, {"internalType": "uint256", "name": "intervalSeconds", "type": "uint256"}, {"internalType": "string", "name": "lastWillCID", "type": "string"}], "name": "createVault", "outputs": [{"internalType": "address", "name": "vaultAddress", "type": "address"}], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [], "name": "defaultExecutor", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "feeRecipient", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "getTotalVaults", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"internalType": "address", "name": "user", "type": "address"}], "name": "getUserVaults", "outputs": [{"internalType": "address[]", "name": "", "type": "address[]"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "owner", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "renounceOwnership", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [], "name": "totalVaults", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"internalType": "address", "name": "newOwner", "type": "address"}], "name": "transferOwnership", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [], "name": "usdc", "outputs": [{"internalType": "contract IERC20", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"internalType": "address", "name": "", "type": "address"}, {"internalType": "uint256", "name": "", "type": "uint256"}], "name": "userVaults", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"}
]

VAULT_ABI = [
    {"inputs": [], "name": "owner", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "beneficiary", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "executor", "outputs": [{"internalType": "address", "name": "", "type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "lastHeartbeat", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "heartbeatInterval", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "claimed", "outputs": [{"internalType": "bool", "name": "", "type": "bool"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "isClaimable", "outputs": [{"internalType": "bool", "name": "", "type": "bool"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "remainingTime", "outputs": [{"internalType": "uint256", "name": "", "type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "claim", "outputs": [], "stateMutability": "nonpayable", "type": "function"}
]


class VaultService:
    def __init__(self):
        self.w3 = AsyncWeb3(AsyncWeb3.AsyncHTTPProvider(settings.ARC_TESTNET_RPC))
        self.factory_address = AsyncWeb3.to_checksum_address(settings.FACTORY_ADDRESS)

    async def get_vault_lifecycle_state(self, vault_address: str) -> dict:
        try:
            checksum_address = AsyncWeb3.to_checksum_address(vault_address)
            vault_contract = self.w3.eth.contract(address=checksum_address, abi=VAULT_ABI)

            last_hb = await vault_contract.functions.lastHeartbeat().call()
            hb_interval = await vault_contract.functions.heartbeatInterval().call()
            is_claimed = await vault_contract.functions.claimed().call()
            
            try:
                is_claimable = await vault_contract.functions.isClaimable().call()
            except Exception:
                current_time = int(time.time())
                is_claimable = (current_time > (last_hb + hb_interval)) and not is_claimed

            try:
                rem_time = await vault_contract.functions.remainingTime().call()
            except Exception:
                current_time = int(time.time())
                rem_time = max(0, (last_hb + hb_interval) - current_time)

            return {
                "type": "InheritanceVault",
                "vault_address": vault_address,
                "last_heartbeat": last_hb,
                "heartbeat_interval": hb_interval,
                "is_claimed": is_claimed,
                "is_claimable": is_claimable,
                "remaining_seconds": rem_time,
                "status": "claimed" if is_claimed else ("claimable" if is_claimable else "active")
            }

        except Exception as e:
            logger.warning(f"⚠️ Unable to read on-chain vault ({vault_address}) state, falling back to ready mode: {e}")
            return {
                "type": "InheritanceVault",
                "vault_address": vault_address,
                "last_heartbeat": int(time.time()),
                "heartbeat_interval": 2592000,
                "is_claimed": False,
                "is_claimable": True,
                "remaining_seconds": 0,
                "status": "ready"
            }

    async def get_vault_address(self, will_id: str) -> str:
        if AsyncWeb3.is_address(will_id):
            return AsyncWeb3.to_checksum_address(will_id)
        return "0x0000000000000000000000000000000000000000"