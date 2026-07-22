import os
import logging
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

from app.config import settings
from app.middleware.x402_middleware import X402PaymentMiddleware
from app.routers.vault_router import router as vault_router

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("uvicorn")

app = FastAPI(
    title="Arc Legacy - Digital Will Inheritance System",
    version="1.0.0",
    description="Arc Testnet + Circle On-Chain Inheritance System"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    logger.error(f"❌ Request Validation Failed: {exc.errors()} | Body: {await request.body()}")
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"detail": exc.errors(), "message": "Request parameters mismatch with backend schema"},
    )

app.add_middleware(X402PaymentMiddleware)
app.include_router(vault_router)

logger.info(f"🚀 Arc Legacy Started | Agent: {settings.CIRCLE_AGENT_WALLET_ID}")
logger.info(f"🏭 Factory: {settings.FACTORY_ADDRESS}")

@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "agent_wallet_id": settings.CIRCLE_AGENT_WALLET_ID,
        "agent_address": settings.CIRCLE_AGENT_ADDRESS,
        "factory": settings.FACTORY_ADDRESS
    }