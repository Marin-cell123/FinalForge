⚡ FinalForge - Decentralized Legacy Vault & Settlement Agent
FinalForge is a decentralized legacy inheritance vault and automated settlement system deployed on the Arc Testnet. Through deep integration between smart contracts and the Circle Agent Wallet, the Agent Wallet takes full control of the vault's settlement execution. Once the settlement conditions are met, the beneficiary can execute on-chain silent asset liquidation and inheritance withdrawal with zero wallet signatures or Gas fees required, simply by issuing a command.

🌟 Key Features
🛡️ Decentralized Legacy Vaults

Supports configuring beneficiary addresses (EVM wallets or agent wallets) and customizable timelock parameters.

Funds are completely locked in independent on-chain vault contracts to ensure inheritance security and asset isolation.

🤖 Zero-Signature Silent Execution

Settlement permissions for the factory and vault contracts are managed directly by the Circle Agent Wallet.

When the countdown expires or settlement conditions are fulfilled, the beneficiary requires no Web3 wallet signatures or Gas payment. By simply entering a trigger command in the frontend, the Agent Wallet automatically invokes the smart contract to execute silent settlement and transfer assets directly to the beneficiary's wallet.

📜 Last Will Message

When deploying a vault, a personal message for the beneficiary can be encrypted and stored synchronously in the configuration/backend storage, which is automatically revealed upon successful asset withdrawal.

🔍 Execution Terminal

Features a built-in transaction tracking terminal in the frontend that parses authorization (Approve) transactions and deployment fees in real time during vault creation, significantly lowering the Web3 barrier to entry.

🏗️ Tech Stack
Frontend
Core Framework: React 19 + Vite

Web3 Stack: Wagmi, Viem, RainbowKit, Ethers.js (v6)

Styling & UI: Tailwind CSS

Backend & Agent Service
Framework: Python 3.10+ / FastAPI

Services:

Agent Service: Integrated with Circle Developer Controlled Wallets SDK & Web3.py (manages Agent Wallet key delegation and automated settlement execution)

AI Service: Assists with inheritance interaction and intelligent command parsing

Vault / Payment Services: Handles on-chain vault operations and settlement flows

Blockchain
Network: Arc Testnet (Chain ID: 5042002)

Gas & Settlement Asset: USDC (6 Decimals)

Factory Contract: 0xebCbA52b42Faa0523142Fa08988c217E4fbCc756

🔄 Settlement Workflow
Plaintext


[Testator] ──(Sign & Approve Vault Creation)──> [Vault Contract]
                                                       │
                                            (Timelock Expires / Inactive)
                                                       │
                                                       ▼
[Beneficiary (Issue Command)] ──(Trigger Command)──> [Backend Agent Service] ──(Agent Wallet Signs & Pays Gas)──> [Vault Liquidated & Transferred] ──> [Beneficiary Receives Assets]
🚀 Quick Start
1. Frontend Setup
Bash


# Navigate to frontend directory
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
2. Backend & Agent Service Setup
Bash


# Navigate to backend directory
cd backend

# Install Python dependencies
pip install -r requirements.txt

# Configure environment variables (Must include Circle Agent Wallet credentials and Arc Testnet RPC)
cp .env.example .env

# Start FastAPI server
python main.py