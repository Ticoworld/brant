#include "market_cells.h"
#include "fixed_curve.h"
#include "phase2_codes.h"

enum {
  MARKET_ARGS_LENGTH = BRANT_FIXED_CURVE_TERMS_LENGTH + 32,
  SCRIPT_HEADER_LENGTH = 53,
  CUSTODY_ARGS_LENGTH = 128,
};

int main(void) {
  uint8_t script[SCRIPT_HEADER_LENGTH + MARKET_ARGS_LENGTH], self[32], asset[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) || size != sizeof(script)) return 1;
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 1;
  const uint8_t *args = script + SCRIPT_HEADER_LENGTH;
  brant_fixed_curve terms;
  if (brant_fixed_curve_decode(args, BRANT_FIXED_CURVE_TERMS_LENGTH, &terms)) return 2;

  const int inputs = count_cells(CKB_SOURCE_INPUT), outputs = count_cells(CKB_SOURCE_OUTPUT);
  uint8_t owner[32];
  if (inputs < 5 || outputs != 5 || !phase2_wallet_group(4, inputs, 4, owner) ||
      !phase2_only_lock_cells(self, CKB_SOURCE_INPUT, inputs, 0, 1) ||
      !phase2_only_lock_cells(self, CKB_SOURCE_OUTPUT, outputs, 0, 1)) return 3;

  uint8_t inventory_in[BRANT_ASSET_STATE_LENGTH], inventory_out[BRANT_ASSET_STATE_LENGTH];
  if (field(asset, 32, 0, CKB_SOURCE_INPUT, CKB_CELL_FIELD_TYPE_HASH) ||
      !phase2_lineage_cell(0, CKB_SOURCE_INPUT, self, asset, inventory_in, sizeof(inventory_in)) ||
      !phase2_lineage_cell(0, CKB_SOURCE_OUTPUT, self, asset, inventory_out, sizeof(inventory_out)) ||
      !phase2_marker(1, self, args + BRANT_FIXED_CURVE_TERMS_LENGTH, asset) ||
      memcmp(inventory_in + 16, inventory_out + 16, 32)) return 4;

  uint8_t custody_script[SCRIPT_HEADER_LENGTH + CUSTODY_ARGS_LENGTH], custody_lock[32];
  size = sizeof(custody_script);
  if (ckb_load_cell_by_field(custody_script, &size, 0, 2, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK) ||
      size != sizeof(custody_script) || custody_script[48] != 2 ||
      memcmp(custody_script + 16, BRANT_PHASE2_CUSTODY_CODE, 32)) return 5;
  const uint8_t *custody_domain = custody_script + SCRIPT_HEADER_LENGTH;
  if (memcmp(custody_domain, self, 32) || memcmp(custody_domain + 32, asset, 32) ||
      memcmp(custody_domain + 96, inventory_in + 16, 32) ||
      field(custody_lock, 32, 2, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH)) return 5;

  uint8_t custody_in[BRANT_ASSET_STATE_LENGTH], custody_out[BRANT_ASSET_STATE_LENGTH];
  if (!phase2_lineage_cell(2, CKB_SOURCE_INPUT, custody_lock, asset, custody_in, sizeof(custody_in)) ||
      !phase2_lineage_cell(2, CKB_SOURCE_OUTPUT, custody_lock, asset, custody_out, sizeof(custody_out)) ||
      !phase2_marker(3, custody_lock, inventory_in + 16, asset) ||
      !phase2_same_capacity(2, CKB_SOURCE_INPUT, 2)) return 6;

  const __uint128_t before = phase2_amount(inventory_in), after = phase2_amount(inventory_out);
  const __uint128_t custody_before = phase2_amount(custody_in), custody_after = phase2_amount(custody_out);
  if (before > terms.supply || after > terms.supply || before == after ||
      custody_before > terms.supply - before || custody_after > terms.supply - after) return 7;
  if (after < before) {
    if (custody_after < custody_before || custody_after - custody_before != before - after) return 7;
  } else {
    if (custody_after > custody_before || custody_before - custody_after != after - before) return 7;
  }

  uint64_t reserve_before, reserve_after, capacity_before, capacity_after;
  if (brant_fixed_curve_reserve(&terms, terms.supply - before, &reserve_before) ||
      brant_fixed_curve_reserve(&terms, terms.supply - after, &reserve_after) ||
      reserve_before == reserve_after ||
      phase2_capacity(0, CKB_SOURCE_INPUT, &capacity_before) ||
      phase2_capacity(0, CKB_SOURCE_OUTPUT, &capacity_after) ||
      capacity_before != terms.capacity_floor + reserve_before ||
      capacity_after != terms.capacity_floor + reserve_after) return 8;
  return 0;
}
