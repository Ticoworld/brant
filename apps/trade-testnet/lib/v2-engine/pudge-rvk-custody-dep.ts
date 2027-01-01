import {PUDGE_GATE2_STAGE_TXS} from "./pudge-public-registry.ts";

export const historicalRvkCustodyOutPoint = {txHash:PUDGE_GATE2_STAGE_TXS.code,index:"0x0"} as const;

// Byte-identical custody code confirmed in Pudge block 23580191. The original
// deployment remains the historical identity anchor.
export const registeredRvkCustodyOutPoint = {
  txHash:"0x3d933d5b4152cdc0e0928355846cc4f2d21dfc97f02301166e39e95e1744f74d",
  index:"0x0",
} as const;
