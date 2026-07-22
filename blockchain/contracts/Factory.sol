// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./InheritanceVault.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract InheritanceFactory is Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    address public feeRecipient;
    address public defaultExecutor;

    uint256 public constant BASE_FEE = 100000;
    uint256 public constant DAILY_FEE = 10000;

    mapping(address => address[]) public userVaults;
    address[] public allVaults;
    uint256 public totalVaults;

    event VaultCreated(
        address indexed vaultAddress,
        address indexed owner,
        address indexed beneficiary,
        address executor,
        uint256 intervalSeconds,
        uint256 feePaid
    );

    constructor(address _usdc, address _feeRecipient, address _defaultExecutor) Ownable(msg.sender) {
        usdc = IERC20(_usdc);
        feeRecipient = _feeRecipient;
        defaultExecutor = _defaultExecutor;
    }

    function createVault(
        address beneficiary,
        address executor,
        uint256 intervalSeconds,
        string memory lastWillCID
    ) external returns (address vaultAddress) {
        require(beneficiary != address(0), "beneficiary zero");
        require(intervalSeconds > 0, "invalid interval");

        if (executor == address(0)) {
            executor = defaultExecutor;
        }

        uint256 daysCount = (intervalSeconds + 1 days - 1) / 1 days;
        uint256 totalFee = BASE_FEE + (DAILY_FEE * daysCount);

        usdc.safeTransferFrom(msg.sender, feeRecipient, totalFee);

        InheritanceVault vault = new InheritanceVault(
            address(usdc),
            msg.sender,
            beneficiary,
            executor,
            intervalSeconds,
            lastWillCID
        );

        vaultAddress = address(vault);
        userVaults[msg.sender].push(vaultAddress);
        allVaults.push(vaultAddress);
        totalVaults++;

        emit VaultCreated(vaultAddress, msg.sender, beneficiary, executor, intervalSeconds, totalFee);
    }

    function getUserVaults(address user) external view returns (address[] memory) {
        return userVaults[user];
    }

    function getTotalVaults() external view returns (uint256) {
        return totalVaults;
    }
}