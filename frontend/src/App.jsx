import React, { useState } from 'react';
import { ethers } from 'ethers';
import axios from 'axios';

const FACTORY_ADDRESS = "0xebCbA52b42Faa0523142Fa08988c217E4fbCc756";
const USDC_ADDRESS = "0x3600000000000000000000000000000000000000";
const API_BASE = "https://31-58-87-130.sslip.io/api/will";

const waitForTxWithRetry = async (tx, maxRetries = 6, delayMs = 6000) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const receipt = await tx.wait(1);
      return receipt;
    } catch (error) {
      const errorStr = JSON.stringify(error) + (error?.message || "");
      if (errorStr.includes("429") || errorStr.includes("request limit reached")) {
        console.warn(`⚠️ RPC Rate limit hit (429), retrying attempt ${attempt}/${maxRetries}...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else {
        throw error;
      }
    }
  }
  throw new Error("Network congestion. Please verify transaction status on the block explorer.");
};

export default function App() {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(false);

  const [beneficiary, setBeneficiary] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [intervalSeconds, setIntervalSeconds] = useState(""); // ~90 Days
  const [lastWillMessage, setLastWillMessage] = useState("Take care of yourself, all assets are left to you.");

  const [activeFlow, setActiveFlow] = useState("idle"); // "create" | "claim" | "idle"
  const [currentStep, setCurrentStep] = useState(0);    // Steps 1~4
  const [terminalLogs, setTerminalLogs] = useState([]);

  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: "agent",
      time: "10:00 AM",
      text: "🤖 Arc Legacy Liquidation Terminal Ready.\n• Powered by Agent Wallet silent execution for automatic inheritance settlement.\n• Claim format: 'claim [vault_address]'"
    }
  ]);

  const getFormattedTime = () => {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const addLog = (msg, type = 'info') => {
    setTerminalLogs(prev => [...prev, { time: getFormattedTime(), msg, type }]);
  };

  const connectWallet = async () => {
    const provider = window.okxwallet || window.ethereum;
    if (!provider) return alert("Web3 Wallet not detected. Please install OKX Wallet or MetaMask.");
    try {
      const accounts = await provider.request({ method: 'eth_requestAccounts' });
      setAccount(accounts[0]);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateVault = async () => {
    const provider = window.okxwallet || window.ethereum;
    if (!account) {
      await connectWallet();
      return;
    }
    if (!beneficiary) return alert("Please enter a valid beneficiary address (EVM or Agent Wallet)");

    try {
      setLoading(true);
      setActiveFlow("create");
      setTerminalLogs([]);

      const browserProvider = new ethers.BrowserProvider(provider);
      browserProvider.pollingInterval = 8000;
      const signer = await browserProvider.getSigner();

      const willContent = lastWillMessage.trim() || "Take care!";
      const finalExecutor = ethers.ZeroAddress;

      const daysCount = BigInt(Math.ceil(Number(intervalSeconds) / 86400));
      const totalFee = BigInt(100000) + (BigInt(10000) * daysCount);

      // 💡 动态预估 Gas 工具函数 (加上 1.5 倍余量)
      const getSafeGas = async (estimateFn, defaultGas) => {
        try {
          const estimated = await estimateFn();
          return (estimated * 15n) / 10n;
        } catch (e) {
          console.warn("⚠️ Gas 估算失败，回退默认值:", defaultGas, e);
          return BigInt(defaultGas);
        }
      };

      const usdcAbi = [
        "function approve(address spender, uint256 amount) public returns (bool)",
        "function allowance(address owner, address spender) public view returns (uint256)"
      ];
      const usdcContract = new ethers.Contract(USDC_ADDRESS, usdcAbi, signer);

      // ==================== Step 1: Approve Factory Fee ====================
      setCurrentStep(1);
      addLog(`👉 [Step 1/4] Checking and authorizing Factory fee...`, 'info');
      addLog(`💡 Explanation: Requesting token approval. Factory charges ${(Number(totalFee) / 1e6).toFixed(2)} USDC.`, 'explain');

      const currentFactoryAllowance = await usdcContract.allowance(account, FACTORY_ADDRESS);
      if (currentFactoryAllowance < totalFee) {
        if (currentFactoryAllowance > 0n) {
          addLog(`⚠️ 重置 Factory 授权额度为 0...`, 'warning');
          const resetGas = await getSafeGas(() => usdcContract.approve.estimateGas(FACTORY_ADDRESS, 0n), 100000);
          const resetTx = await usdcContract.approve(FACTORY_ADDRESS, 0n, { gasLimit: resetGas });
          await waitForTxWithRetry(resetTx);
        }

        const approveFeeGas = await getSafeGas(() => usdcContract.approve.estimateGas(FACTORY_ADDRESS, totalFee), 150000);
        const approveFactoryTx = await usdcContract.approve(FACTORY_ADDRESS, totalFee, { gasLimit: approveFeeGas });
        addLog(`⏳ Awaiting block confirmation for Step 1 (Tx: ${approveFactoryTx.hash.slice(0, 10)}...)`, 'info');
        await waitForTxWithRetry(approveFactoryTx);
        addLog(`✅ Step 1 complete! Factory service fee approved.`, 'success');
      } else {
        addLog(`✅ Step 1 已跳过: 已有 Factory 授权额度足够。`, 'success');
      }

      // ==================== Step 2: Deploy Vault ====================
      setCurrentStep(2);
      addLog(`👉 [Step 2/4] Deploying custom Vault contract to Arc Testnet...`, 'info');
      addLog(`💡 Explanation: Initiating createVault transaction. Last Will message will be saved in configuration.`, 'explain');

      const factoryAbi = [
        "function createVault(address beneficiary, address executor, uint256 intervalSeconds, string memory lastWillCID) external returns (address)",
        "event VaultCreated(address indexed vaultAddress, address indexed owner, address indexed beneficiary, address executor, uint256 intervalSeconds, uint256 feePaid)"
      ];
      const factory = new ethers.Contract(FACTORY_ADDRESS, factoryAbi, signer);

      const createVaultGas = await getSafeGas(
        () => factory.createVault.estimateGas(
          ethers.getAddress(beneficiary),
          finalExecutor,
          BigInt(intervalSeconds),
          willContent
        ),
        500000
      );

      const tx = await factory.createVault(
        ethers.getAddress(beneficiary),
        finalExecutor,
        BigInt(intervalSeconds),
        willContent,
        { gasLimit: createVaultGas }
      );

      addLog(`⏳ Waiting for Step 2 deployment confirmation...`, 'info');
      const receipt = await waitForTxWithRetry(tx);
      if (receipt.status !== 1) throw new Error("Vault deployment failed on Factory");

      const event = receipt.logs
        .map(log => { try { return factory.interface.parseLog(log); } catch { return null; } })
        .find(e => e?.name === "VaultCreated");

      if (!event) throw new Error("VaultCreated event logs not found");
      const vaultAddress = event.args.vaultAddress;
      const actualExecutor = event.args.executor;
      addLog(`🎉 Step 2 complete! Vault deployed at: ${vaultAddress}`, 'success');

      // ==================== Step 3: Approve Vault Deposit ====================
      setCurrentStep(3);
      addLog(`👉 [Step 3/4] Authorizing Vault to deposit ${depositAmount} USDC...`, 'info');
      addLog(`💡 Explanation: Approving vault contract to lock USDC tokens from your account.`, 'explain');

      const depositAmountUnits = ethers.parseUnits(depositAmount, 6);

      const currentVaultAllowance = await usdcContract.allowance(account, vaultAddress);
      if (currentVaultAllowance > 0n) {
        addLog(`⚠️ 检测到 Vault 已有授权，正在重置授权额度为 0...`, 'warning');
        const resetGas = await getSafeGas(() => usdcContract.approve.estimateGas(vaultAddress, 0n), 100000);
        const resetTx = await usdcContract.approve(vaultAddress, 0n, { gasLimit: resetGas });
        await waitForTxWithRetry(resetTx);
      }

      const approveVaultGas = await getSafeGas(() => usdcContract.approve.estimateGas(vaultAddress, depositAmountUnits), 150000);
      const approveVaultTx = await usdcContract.approve(vaultAddress, depositAmountUnits, { gasLimit: approveVaultGas });
      addLog(`⏳ Awaiting approval confirmation for Step 3...`, 'info');
      await waitForTxWithRetry(approveVaultTx);
      addLog(`✅ Step 3 successful! Vault allowance set.`, 'success');

      await new Promise(resolve => setTimeout(resolve, 1500));

      // ==================== Step 4: Execute Deposit ====================
      setCurrentStep(4);
      addLog(`👉 [Step 4/4] Executing deposit() to lock ${depositAmount} USDC...`, 'info');
      addLog(`💡 Explanation: Funds are locked on-chain, timelock countdown initiated!`, 'explain');

      const vaultAbi = ["function deposit(uint256 amount) external"];
      const vault = new ethers.Contract(vaultAddress, vaultAbi, signer);

      const depositGas = await getSafeGas(() => vault.deposit.estimateGas(depositAmountUnits), 200000);
      const depositTx = await vault.deposit(depositAmountUnits, { gasLimit: depositGas });
      await waitForTxWithRetry(depositTx);

      await axios.post(`${API_BASE}/create`, {
        owner: ethers.getAddress(account),
        beneficiary: ethers.getAddress(beneficiary),
        executor: ethers.getAddress(actualExecutor || ethers.ZeroAddress),
        last_will_cid: willContent,
        vault_address: ethers.getAddress(vaultAddress)
      });

      addLog(`🎉 Setup Complete! Legacy Vault configured and funded.`, 'success');

      setMessages(prev => [...prev, {
        id: Date.now(),
        sender: "agent",
        time: getFormattedTime(),
        text: `🎉 Legacy Vault Created Successfully!\n• Vault Address: ${vaultAddress}\n• Beneficiary: ${beneficiary}\n• Deposited Assets: ${depositAmount} USDC\n• Last Will Message: "${willContent}"`
      }]);

      alert(`Vault created successfully! Address: ${vaultAddress}`);
    } catch (err) {
      console.error(err);
      addLog(`❌ Creation Failed: ${err.reason || err.message}`, 'error');
      alert(`Creation Failed: ${err.reason || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const fetchVaultWillMessage = async (vaultAddress) => {
    try {
      const infoRes = await axios.get(`${API_BASE}/info/${vaultAddress.toLowerCase()}`);
      const data = infoRes.data || {};
      let msg = data.last_will_cid || data.will_message || data.message || data.will_id || "";
      if (typeof msg === 'string' && msg.startsWith("0x") && msg.length === 42) {
        msg = "";
      }
      return msg;
    } catch (e) {
      console.log("No legacy message found or query failed", e);
      return "";
    }
  };

  const handleAgentWalletClaim = async (vaultAddress) => {
    try {
      setLoading(true);
      setActiveFlow("claim");
      setTerminalLogs([]);
      setCurrentStep(1);

      addLog(`👉 Initiating Agent Wallet Silent Claim...`, 'info');
      addLog(`💡 Explanation: Agent verifying vault trigger status off-chain...`, 'explain');

      const fetchedWillMsg = await fetchVaultWillMessage(vaultAddress);

      await new Promise(r => setTimeout(r, 600));
      setCurrentStep(2);
      addLog(`👉 Circle Agent Wallet constructing private key signature...`, 'info');

      const response = await axios.post(`${API_BASE}/claim-by-agent`, {
        vault_address: ethers.getAddress(vaultAddress)
      });

      if (response.data?.success || response.data?.status === "success") {
        setCurrentStep(3);
        const txHash = response.data.txHash || response.data.tx_hash || 'Success';
        addLog(`⚡ Agent transaction broadcasted (TxHash: ${txHash.slice(0, 10)}...)`, 'info');

        await new Promise(r => setTimeout(r, 800));
        setCurrentStep(4);
        addLog(`🎉 [Agent Settlement Complete] Funds transferred successfully!`, 'success');

        const willMsgDisplay = fetchedWillMsg ? `\n📜 Attached Will Message: "${fetchedWillMsg}"` : "";

        setMessages(prev => [...prev, {
          id: Date.now() + 2,
          sender: "agent",
          time: getFormattedTime(),
          text: `🤖 [Agent Wallet Claim Success] Agent successfully liquidated legacy for beneficiary!${willMsgDisplay}\nTx Hash: ${txHash}`
        }]);
      } else {
        throw new Error(response.data?.message || "Agent claim execution failed");
      }
    } catch (err) {
      console.error(err);
      addLog(`❌ Agent Claim Failed: ${err.response?.data?.detail || err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSendMessage = async () => {
    if (!chatInput.trim()) return;

    const userText = chatInput;
    setMessages(prev => [...prev, { id: Date.now(), sender: "user", time: getFormattedTime(), text: userText }]);
    setChatInput("");

    const addressMatch = userText.match(/0x[a-fA-F0-9]{40}/);
    const extractedVault = addressMatch ? addressMatch[0] : null;

    if (userText.toLowerCase().includes("claim")) {
      if (extractedVault) {
        setMessages(prev => [...prev, { 
          id: Date.now() + 1, 
          sender: "agent", 
          time: getFormattedTime(), 
          text: `⚡ Command received. Instructing Agent Wallet to trigger on-chain claim...` 
        }]);
        await handleAgentWalletClaim(extractedVault);
      } else {
        setMessages(prev => [...prev, { 
          id: Date.now() + 1, 
          sender: "agent", 
          time: getFormattedTime(), 
          text: "❌ Valid vault address not detected. Format: 'claim 0x1234...5678'" 
        }]);
      }
    } else {
      setMessages(prev => [...prev, { 
        id: Date.now() + 1, 
        sender: "agent", 
        time: getFormattedTime(), 
        text: "🤖 Please enter command: 'claim [vault_address]'" 
      }]);
    }
  };

  return (
    <div style={{ backgroundColor: '#F8FAFC', minHeight: '100vh', padding: '30px 20px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', gap: '24px' }}>
        
        {/* Left Main Panel */}
        <div style={{ flex: '1.2', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Header Network Bar with FinalForge Title */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', padding: '12px 20px', border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ backgroundColor: '#2D8A6B', color: '#FFFFFF', padding: '5px 8px', borderRadius: '6px', fontWeight: 'bold', fontSize: '14px' }}>
                ⚡
              </div>
              <span style={{ fontSize: '18px', fontWeight: '700', color: '#0F172A', letterSpacing: '-0.3px' }}>
                FinalForge
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#64748B' }}>Network:</span>
                <span style={{ fontSize: '11px', color: '#10B981', backgroundColor: '#ECFDF5', padding: '2px 8px', borderRadius: '4px', fontWeight: '600' }}>ARC Testnet</span>
              </div>
              
              {account ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#E8F5E9', padding: '6px 12px', borderRadius: '8px', border: '1px solid #C8E6C9' }}>
                  <span style={{ width: '8px', height: '8px', backgroundColor: '#2D8A6B', borderRadius: '50%' }}></span>
                  <span style={{ fontSize: '12px', fontFamily: 'monospace', fontWeight: '600', color: '#2D8A6B' }}>
                    {`${account.slice(0, 6)}...${account.slice(-4)}`}
                  </span>
                </div>
              ) : (
                <button onClick={connectWallet} style={{ backgroundColor: '#2D8A6B', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '8px 16px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>
                  Connect Wallet
                </button>
              )}
            </div>
          </div>

          {/* Vault Creation Form */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '24px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '18px' }}>
              <div style={{ backgroundColor: '#E8F5E9', width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2D8A6B' }}>
                <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: '600', color: '#0F172A' }}>Create Legacy Vault</h2>
                <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748B' }}>Configure beneficiary and timelock duration for decentralized asset inheritance.</p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '500', color: '#334155', marginBottom: '4px' }}>Beneficiary Address</label>
                <input 
                  type="text" 
                  placeholder="Enter EVM or Agent Wallet address (0x...)" 
                  value={beneficiary} 
                  onChange={e => setBeneficiary(e.target.value)} 
                  style={{ width: '100%', padding: '10px 12px', backgroundColor: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box', outline: 'none' }} 
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '500', color: '#334155', marginBottom: '4px' }}>Last Will Message</label>
                <input 
                  type="text" 
                  placeholder="Attach a message for the beneficiary..." 
                  value={lastWillMessage} 
                  onChange={e => setLastWillMessage(e.target.value)} 
                  style={{ width: '100%', padding: '10px 12px', backgroundColor: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box', outline: 'none' }} 
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '500', color: '#334155', marginBottom: '4px' }}>USDC Deposit Amount</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input 
                    type="number" 
                    value={depositAmount} 
                    onChange={e => setDepositAmount(e.target.value)} 
                    style={{ width: '100%', padding: '10px 12px', backgroundColor: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box', outline: 'none' }} 
                  />
                  <span style={{ position: 'absolute', right: '12px', fontSize: '12px', color: '#64748B', fontWeight: '500' }}>USDC</span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '500', color: '#334155', marginBottom: '4px' }}>Lock Duration (Seconds)</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input 
                    type="number" 
                    value={intervalSeconds} 
                    onChange={e => setIntervalSeconds(e.target.value)} 
                    style={{ width: '100%', padding: '10px 12px', backgroundColor: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box', outline: 'none' }} 
                  />
                  <span style={{ position: 'absolute', right: '12px', fontSize: '11px', color: '#64748B' }}>
                    ~{(Number(intervalSeconds) / 86400).toFixed(1)} Days
                  </span>
                </div>
              </div>

              <button 
                onClick={handleCreateVault} 
                disabled={loading}
                style={{ width: '100%', padding: '12px', marginTop: '6px', backgroundColor: '#2D8A6B', color: '#FFFFFF', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer', opacity: loading ? 0.7 : 1 }}
              >
                {loading ? "Processing On-Chain Transaction..." : "Connect & Create Vault"}
              </button>
            </div>
          </div>

          {/* Claim Terminal */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', height: '360px', overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: '600', color: '#0F172A' }}>Claim Terminal</h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '11px', color: '#64748B' }}>Automated liquidation powered by Agent Wallet.</p>
              </div>
            </div>

            <div style={{ flex: 1, padding: '16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', backgroundColor: '#FCFDFE' }}>
              {messages.map((msg) => (
                <div key={msg.id} style={{ display: 'flex', gap: '10px', justifyContent: msg.sender === 'user' ? 'flex-end' : 'flex-start' }}>
                  <div style={{ padding: '10px 14px', borderRadius: '10px', fontSize: '12px', lineHeight: '1.5', backgroundColor: msg.sender === 'user' ? '#E2E8F0' : '#F1F5F9', color: '#1E293B', whiteSpace: 'pre-line', maxWidth: '85%' }}>
                    {msg.text}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ padding: '10px 16px', borderTop: '1px solid #F1F5F9', backgroundColor: '#FFFFFF' }}>
              <div style={{ display: 'flex', alignItems: 'center', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '2px 8px', gap: '8px' }}>
                <input 
                  type="text" 
                  placeholder="Enter 'claim [vault_address]' to trigger inheritance claim..." 
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                  style={{ flex: 1, border: 'none', background: 'none', outline: 'none', padding: '8px 0', fontSize: '12px', color: '#334155' }}
                />
                <button 
                  onClick={handleSendMessage}
                  disabled={loading}
                  style={{ backgroundColor: '#2D8A6B', border: 'none', borderRadius: '6px', padding: '5px 12px', color: '#FFFFFF', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}
                >
                  Execute
                </button>
              </div>
            </div>
          </div>

        </div>

        {/* Right Execution Terminal */}
        <div style={{ flex: '1', backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '20px', display: 'flex', flexDirection: 'column', boxShadow: '0 1px 3px rgba(0,0,0,0.02)', height: 'calc(100vh - 60px)', position: 'sticky', top: '30px' }}>
          
          <div style={{ borderBottom: '1px solid #F1F5F9', paddingBottom: '12px', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '600', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '8px', height: '8px', backgroundColor: loading ? '#F59E0B' : '#10B981', borderRadius: '50%', display: 'inline-block' }}></span>
              Execution Terminal
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748B' }}>
              Real-time parsing of on-chain approvals, gas fees, and transaction flows.
            </p>
          </div>

          {/* Step Indicators */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '16px' }}>
            <StepCard num={1} title={activeFlow === 'create' ? "Approve Fee" : "Verify Lock"} active={currentStep === 1} done={currentStep > 1} />
            <StepCard num={2} title={activeFlow === 'create' ? "Deploy Vault" : "Sign Claim"} active={currentStep === 2} done={currentStep > 2} />
            <StepCard num={3} title={activeFlow === 'create' ? "Approve Vault" : "Broadcast Tx"} active={currentStep === 3} done={currentStep > 3} />
            <StepCard num={4} title={activeFlow === 'create' ? "Lock Assets" : "Settled"} active={currentStep === 4} done={currentStep === 4} />
          </div>

          {/* Real-time Terminal Output */}
          <div style={{ flex: 1, backgroundColor: '#FAFAFA', borderRadius: '12px', padding: '14px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace', fontSize: '12px', overflowY: 'auto', border: '1px solid #E2E8F0' }}>
            {terminalLogs.length === 0 ? (
              <div style={{ color: '#94A3B8', textAlign: 'center', paddingTop: '180px', lineHeight: '1.8' }}>
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>🛡️</div>
                Awaiting creation or claim operation...<br />
                Real-time on-chain transaction breakdown will be displayed here.
              </div>
            ) : (
              terminalLogs.map((log, index) => (
                <div key={index} style={{ marginBottom: '10px', lineHeight: '1.5', padding: '6px 10px', borderRadius: '6px', backgroundColor: log.type === 'explain' ? '#FEF3C7' : log.type === 'success' ? '#ECFDF5' : '#FFFFFF', border: `1px solid ${log.type === 'explain' ? '#FCD34D' : log.type === 'success' ? '#A7F3D0' : '#E2E8F0'}` }}>
                  <span style={{ color: '#64748B', marginRight: '8px', fontSize: '11px' }}>[{log.time}]</span>
                  <span style={{
                    color: log.type === 'explain' ? '#92400E' : log.type === 'success' ? '#065F46' : log.type === 'error' ? '#DC2626' : '#0369A1',
                    fontWeight: log.type === 'explain' ? '600' : 'normal'
                  }}>
                    {log.msg}
                  </span>
                </div>
              ))
            )}
          </div>

        </div>

      </div>
    </div>
  );
}

function StepCard({ num, title, active, done }) {
  return (
    <div style={{
      backgroundColor: done ? '#ECFDF5' : active ? '#FEF3C7' : '#F8FAFC',
      border: `1px solid ${done ? '#10B981' : active ? '#F59E0B' : '#E2E8F0'}`,
      borderRadius: '8px',
      padding: '8px 4px',
      textAlign: 'center'
    }}>
      <div style={{ fontSize: '10px', fontWeight: 'bold', color: done ? '#10B981' : active ? '#D97706' : '#94A3B8' }}>
        {done ? '✓ Done' : `Step ${num}`}
      </div>
      <div style={{ fontSize: '11px', color: done ? '#065F46' : active ? '#92400E' : '#64748B', marginTop: '2px', fontWeight: '500' }}>
        {title}
      </div>
    </div>
  );
}
