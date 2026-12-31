#include "market_cells.h"
#include "custody_transition.h"
#ifdef BRANT_COLLECTOR_FEES
#include "launch_collector_route.h"
#endif

enum { SCRIPT_HEADER_LENGTH = 53, PHASE2_BUY = 1, PHASE2_SELL = 4, PHASE2_WITHDRAW = 5 };
static uint8_t witness[BRANT_CUSTODY_MAX_WITNESS];

int main(void) {
  uint8_t script[SCRIPT_HEADER_LENGTH + BRANT_CUSTODY_DOMAIN_LENGTH], self[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) || size != sizeof(script)) return 1;
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 1;
  const uint8_t *domain = script + SCRIPT_HEADER_LENGTH;
  const uint8_t *market = domain, *asset = domain + 32, *marker = domain + 96;
#ifdef BRANT_COLLECTOR_FEES
  const int inputs = launch_cell_count(CKB_SOURCE_INPUT), outputs = launch_cell_count(CKB_SOURCE_OUTPUT);
  const int market_trade = inputs >= 5 && outputs >= 5 && lock_is(0, CKB_SOURCE_INPUT, market);
  uint8_t route[LAUNCH_ROUTE_SIZE];
  const int wallet_first = market_trade ? launch_route(inputs, route) : 2;
  if (wallet_first < 0) return 2;
#else
  const int inputs = count_cells(CKB_SOURCE_INPUT), outputs = count_cells(CKB_SOURCE_OUTPUT);
  const int market_trade = inputs >= 5 && outputs == 5 && lock_is(0, CKB_SOURCE_INPUT, market);
  const int wallet_first = market_trade ? 4 : 2;
#endif
  if (!market_trade && (inputs < 3 || outputs != 4)) return 2;
  const int index = market_trade ? 2 : 0;
  const int change = market_trade ? 4 : 3;
  uint8_t owner[32], before[BRANT_CUSTODY_CELL_LENGTH], after[BRANT_CUSTODY_CELL_LENGTH];
  if (!phase2_only_lock_cells(self, CKB_SOURCE_INPUT, inputs, index, index + 1) ||
      !phase2_only_lock_cells(self, CKB_SOURCE_OUTPUT, outputs, index, index + 1) ||
      !phase2_wallet_group(wallet_first, inputs, change, owner) ||
      !phase2_lineage_cell(index, CKB_SOURCE_INPUT, self, asset, before, sizeof(before)) ||
      !phase2_lineage_cell(index, CKB_SOURCE_OUTPUT, self, asset, after, sizeof(after)) ||
      !phase2_marker(index + 1, self, marker, asset) ||
      !phase2_same_capacity(index, CKB_SOURCE_INPUT, index)) return 3;

  size = sizeof(witness);
  if (ckb_load_witness(witness, &size, 0, inputs, CKB_SOURCE_INPUT)) return 4;
  brant_custody_transition transition;
  if (brant_custody_verify(domain, before, after, witness, size, &transition) ||
      transition.count != 1 || transition.extra_length ||
      memcmp(transition.entries, owner, 32)) return 4;

  const __uint128_t amount_before = phase2_amount(before), amount_after = phase2_amount(after);
  if (market_trade) {
    if (!lock_is(0, CKB_SOURCE_OUTPUT, market) ||
        !type_is(0, CKB_SOURCE_INPUT, asset) || !type_is(0, CKB_SOURCE_OUTPUT, asset)) return 5;
    if (transition.operation == PHASE2_BUY && amount_after > amount_before) return 0;
    if (transition.operation == PHASE2_SELL && amount_before > amount_after) return 0;
    return 5;
  }

  uint8_t withdrawn[16];
  if (transition.operation != PHASE2_WITHDRAW || amount_before <= amount_after ||
      !phase2_lineage_cell(2, CKB_SOURCE_OUTPUT, owner, asset, withdrawn, sizeof(withdrawn)) ||
      phase2_amount(withdrawn) != amount_before - amount_after) return 6;
  return 0;
}
