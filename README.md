# SolScavenger — Non-Custodial Solana Rent Recovery & Wallet Security Suite

> Non-custodial Solana Mainnet state-bloat reduction, 0-SOL gasless rent recovery, OpenBook/Serum DEX mega-rent scanner, Jupiter v1 dust sweeper, and `@SolScavengersbot` Telegram security scanner — built by **Corexor Technologies Ltd**.

![SolScavenger](public/solscavenger-logo.png)

## Live Production Links
- **Web App (Mainnet):** [https://solscavenger.com](https://solscavenger.com)
- **Telegram Scanner Bot:** [@SolScavengersbot](https://t.me/SolScavengersbot)
- **Official X / Twitter:** [@solscavenger0](https://x.com/solscavenger0)
- **Solana Actions / Blinks:** [https://solscavenger.com/actions.json](https://solscavenger.com/actions.json)
- **Security Policy (RFC 9116):** [https://solscavenger.com/.well-known/security.txt](https://solscavenger.com/.well-known/security.txt)

## Core Capabilities
- **1-Click Empty Account Reclaim:** Batch-closes empty `0`-balance SPL Token and Token-2022 accounts (`~0.00203928 SOL` each) plus legacy Serum (v1/v2/v3) & OpenBook (v1/v2) DEX OpenOrders accounts (`~0.02336 SOL` each) with dynamic 1,232-byte MTU splitting.
- **0-SOL Atomic Gasless Sponsorship (`/api/sponsor`):** Instruction-allowlisted relayer allows drained wallets holding `0.000000 SOL` to close empty accounts without depositing gas first.
- **Read-Only Pre-Connect Wallet Audit:** Inspect any public base58 Solana wallet address before connecting.
- **Free Wallet Security Tools (`0%` Protocol Fee):**
  - SPL & Token-2022 Delegate Approval Revoker
  - Metaplex Bubblegum cNFT Spam Burner
- **Jupiter Swap API v1 Dust-to-SOL Sweeper:** Batch-swaps low-value dust tokens into SOL via v0 VersionedTransactions and closes emptied accounts.
- **Pro Mode Incinerator & Mass Send:** Selective burning of zero-liquidity rugpulls, spam NFTs, LP tokens, and expired `.sol` domains, plus batch wallet consolidation.
- **Live Telegram Community Bot (`@SolScavengersbot`):** Instant `/scan <address>` and `/approvals <address>` reports for Solana DMs and group chats.

## Non-Custodial Security Architecture
- **Zero Custody:** Private keys and seed phrases are never requested, stored, or transmitted.
- **Native Solana Instructions:** Closures execute official SPL Token (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) `CloseAccount` instructions signed client-side inside Phantom, Solflare, Backpack, Ledger, OKX, Trust, Coinbase Wallet, or Reown/WalletConnect.
- **Transparent Fee Structure:** 20% protocol service fee on recovered rent deposits (80% net credited directly to the user's wallet in the same atomic transaction). Read-only audits, token approval revokes, and cNFT burns are **0% fee**.

## License & Intellectual Property
**Copyright © 2026 Corexor Technologies Ltd. All Rights Reserved.**  
This repository is **source-available for security auditing and ecosystem review only** — see [LICENSE](LICENSE). Copying, cloning, or rebranding the UI, artwork, or application without written permission is prohibited.
