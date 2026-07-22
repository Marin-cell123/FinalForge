import logging
from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.services.vault_service import VaultService

logger = logging.getLogger("uvicorn")


class X402PaymentMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self.vault_service = VaultService()

    async def dispatch(self, request: Request, call_next):
        path = request.url.path.lower()

        # Whitelisted endpoints that bypass 402 verification
        EXCLUDED_KEYWORDS = [
            "/claim-by-agent",
            "/create", 
            "/chat", 
            "/docs", 
            "/openapi", 
            "/health", 
            "/heartbeat", 
            "/info"
        ]

        if any(keyword in path for keyword in EXCLUDED_KEYWORDS):
            return await call_next(request)

        # On-chain X-Will-ID verification for manual claim endpoint
        if path == "/api/will/claim" and request.method == "POST":
            will_id = request.headers.get("X-Will-ID")
            if not will_id:
                return JSONResponse(
                    status_code=402, 
                    content={"detail": "Missing X-Will-ID header", "code": "MISSING_WILL_ID"}
                )

            try:
                vault_address = await self.vault_service.get_vault_address(will_id)
                if not vault_address or vault_address == "0x0000000000000000000000000000000000000000":
                    return JSONResponse(
                        status_code=402, 
                        content={"detail": "Vault not active on-chain", "code": "INACTIVE_VAULT"}
                    )

                request.state.vault_address = vault_address
                request.state.will_id = will_id
                logger.info(f"✅ [X402] Verification passed -> {vault_address}")
            except Exception as e:
                logger.error(f"X402 verification failed: {e}")
                return JSONResponse(status_code=500, content={"detail": f"Chain verification error: {str(e)}"})

        return await call_next(request)