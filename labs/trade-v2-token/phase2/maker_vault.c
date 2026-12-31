#define BRANT_ORDER_HELPERS_ONLY
#include "funded_order.c"
#ifdef BRANT_COLLECTOR_FEES
#include "collector_fee_policy.h"
#endif

enum {
  VAULT = 3, VAULT_ARGS = 33, VAULT_HEADER = 105, VAULT_OWNER = 1, VAULT_ASSET = 33,
  VAULT_PARENT = 65, VAULT_SLOT = 101, WITNESS_HEADER = 20, TRANSITION_HEADER = 5 + VAULT_HEADER,
  LEVEL = 41, FILL_ROW = LEVEL + 16, SPARSE_ROW = 20,
};

static int witness_read(size_t index, size_t offset, uint8_t *data, size_t length) {
  uint64_t available = length;
  return !ckb_load_witness(data, &available, offset, index, CKB_SOURCE_INPUT) && available >= length;
}

static void state_hash(const uint8_t *header, const uint8_t *book_root, uint8_t *hash) {
  uint8_t opening[VAULT_HEADER + 32];
  memcpy(opening, header, VAULT_HEADER);
  memcpy(opening + VAULT_HEADER, book_root, 32);
  commitment(opening, sizeof(opening), hash);
}

static int add_amount(__uint128_t *sum, __uint128_t amount) {
  const __uint128_t old = *sum;
  *sum += amount;
  return *sum >= old;
}

static int vault_spend(const uint8_t *script, size_t index) {
  uint8_t header[WITNESS_HEADER + TRANSITION_HEADER];
  if (!witness_read(index, 0, header, sizeof(header))) return 20;
  const uint32_t size = read_index(header);
  uint64_t witness_size = sizeof(header);
  if (ckb_load_witness(header, &witness_size, 0, index, CKB_SOURCE_INPUT) || witness_size != size ||
      read_index(header + 4) != 16 || read_index(header + 8) != size || read_index(header + 12) != size ||
      read_index(header + 16) != size - WITNESS_HEADER) return 20;
  const uint8_t op = header[WITNESS_HEADER];
  const uint32_t destination = read_index(header + WITNESS_HEADER + 1);
  uint8_t *state = header + WITNESS_HEADER + 5;
  uint8_t outpoint[36];
  uint64_t outpoint_size = sizeof(outpoint);
  if (state[0] != VAULT || ckb_load_input_by_field(outpoint, &outpoint_size, 0, index, CKB_SOURCE_INPUT,
      CKB_INPUT_FIELD_OUT_POINT) || outpoint_size != sizeof(outpoint) || memcmp(state + VAULT_SLOT, outpoint + 32, 4)) return 21;
  uint8_t root[32], hash[32];
  if (op == 1) {
    if (size != sizeof(header) + 32 || !witness_read(index, sizeof(header), root, sizeof(root))) return 22;
    state_hash(state, root, hash);
    return !memcmp(hash, script + SCRIPT_HEADER + 1, 32) && destination != index &&
      lock_is(destination, CKB_SOURCE_INPUT, state + VAULT_OWNER) ? 0 : 22;
  }
  size_t rows_start = sizeof(header), row_width = FILL_ROW, levels, fills_start = 0;
#ifdef BRANT_COLLECTOR_FEES
  uint8_t route[FEE_ROUTE_SIZE];
  if (!witness_read(index, rows_start, route, sizeof(route))) return 23;
  rows_start += sizeof(route);
#endif
  if (op == 2) {
    uint8_t count[4];
    if (!witness_read(index, rows_start, count, sizeof(count))) return 23;
    levels = read_index(count);
    rows_start += sizeof(count);
    row_width = LEVEL;
    fills_start = rows_start + levels * LEVEL;
    if (!levels || fills_start >= size || (size - fills_start) % SPARSE_ROW) return 23;
  } else {
    if (op || size <= rows_start || (size - rows_start) % FILL_ROW) return 23;
    levels = (size - rows_start) / FILL_ROW;
  }

  blake2b_state before_book, after_book;
  blake2b_init(&before_book, 32);
  blake2b_init(&after_book, 32);
  __uint128_t old_asks = 0, new_asks = 0, sold = 0, bought = 0;
  __uint128_t old_bids = 0, new_bids = 0, earned = 0, spent = 0;
#ifdef BRANT_COLLECTOR_FEES
  __uint128_t gross_before = 0;
#endif
  int filled = 0;
  uint8_t sparse[SPARSE_ROW];
  size_t fill_offset = fills_start;
  if (op == 2 && !witness_read(index, fill_offset, sparse, sizeof(sparse))) return 23;
  for (size_t level = 0; level < levels; level++) {
    uint8_t row[FILL_ROW];
    if (!witness_read(index, rows_start + level * row_width, row, row_width)) return 23;
    __uint128_t quantity = 0;
    if (op == 2) {
      if (fill_offset < size) {
        const uint32_t position = read_index(sparse);
        if (position < level || position >= levels) return 23;
        if (position == level) {
          quantity = phase2_amount(sparse + 4);
          if (!quantity) return 23;
          fill_offset += SPARSE_ROW;
          if (fill_offset < size && !witness_read(index, fill_offset, sparse, sizeof(sparse))) return 23;
        }
      }
    } else quantity = phase2_amount(row + LEVEL);
    blake2b_update(&before_book, row, LEVEL);
    const int ask = row[0] == ASK;
    const __uint128_t total = phase2_amount(row + 1), remaining = phase2_amount(row + 17);
    const uint64_t quote = rd(row + 33);
    if (row[0] > BID || !total || !quote || remaining > total || quantity > remaining) return 24;
    const __uint128_t next = remaining - quantity;
    if (ask && (!add_amount(&old_asks, remaining) || !add_amount(&new_asks, next))) return 24;
#ifdef BRANT_COLLECTOR_FEES
    gross_before += cumulative(total - remaining, total, quote, ask);
#endif
    if (quantity || !ask) {
      const uint64_t before = cumulative(total - remaining, total, quote, ask);
      const uint64_t after = quantity ? cumulative(total - next, total, quote, ask) : before;
      const uint64_t gross = after - before;
      if (quantity && (!gross || (next && after == quote))) return 24;
      if (ask) {
        if (!add_amount(&sold, quantity)) return 24;
        earned += gross;
      } else {
        if (!add_amount(&bought, quantity)) return 24;
        spent += gross;
        old_bids += quote - before;
        new_bids += quote - after;
      }
    }
    filled |= quantity != 0;
    memcpy(row + 17, &next, 16);
    blake2b_update(&after_book, row, LEVEL);
  }
  if (!filled || (op == 2 && fill_offset != size)) return 24;
  blake2b_final(&before_book, root, 32);
  state_hash(state, root, hash);
  if (memcmp(hash, script + SCRIPT_HEADER + 1, 32)) return 25;
#ifdef BRANT_COLLECTOR_FEES
  if (!pay_collector_fees(index, route, gross_before, gross_before + earned + spent)) return 29;
#endif

  const uint8_t *asset = state + VAULT_ASSET;
  uint8_t data[16];
  uint64_t before_capacity, after_capacity, before_floor, after_floor;
  if (!type_is(index, CKB_SOURCE_INPUT, asset) || !plain_token(index, CKB_SOURCE_INPUT) ||
      bytes(data, 16, index, CKB_SOURCE_INPUT) || !preserves_asset(asset) ||
      phase2_capacity(index, CKB_SOURCE_INPUT, &before_capacity) ||
      phase2_capacity(destination, CKB_SOURCE_OUTPUT, &after_capacity) ||
      field(&before_floor, 8, index, CKB_SOURCE_INPUT, CKB_CELL_FIELD_OCCUPIED_CAPACITY) ||
      field(&after_floor, 8, destination, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_OCCUPIED_CAPACITY)) return 26;
  const __uint128_t before_tokens = phase2_amount(data);
  if (before_tokens < old_asks || before_tokens < sold || (__uint128_t)before_capacity < before_floor + old_bids ||
      (__uint128_t)before_capacity < spent || after_capacity != (__uint128_t)before_capacity - spent + earned ||
      (__uint128_t)after_capacity < after_floor + new_bids) return 27;
  __uint128_t after_tokens = before_tokens - sold;
  if (!add_amount(&after_tokens, bought) || after_tokens < new_asks || !output_amount(destination, asset, after_tokens)) return 27;

  uint8_t successor[SCRIPT_HEADER + VAULT_ARGS];
  memcpy(successor, script, sizeof(successor));
  memcpy(state + VAULT_PARENT, outpoint, sizeof(outpoint));
  memcpy(state + VAULT_SLOT, &destination, 4);
  blake2b_final(&after_book, root, 32);
  state_hash(state, root, successor + SCRIPT_HEADER + 1);
  return matching_lock(destination, successor, sizeof(successor)) ? 0 : 28;
}

int main(void) {
  uint8_t script[SCRIPT_HEADER + VAULT_ARGS], self[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) || size != sizeof(script) || script[48] != 2 || script[SCRIPT_HEADER] != VAULT) return 19;
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 19;
  for (size_t index = 0; ; index++) {
    uint8_t lock[32];
    const int status = field(lock, sizeof(lock), index, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH);
    if (status == CKB_INDEX_OUT_OF_BOUND) return 0;
    if (status) return 19;
    if (!memcmp(self, lock, sizeof(lock))) {
      const int error = vault_spend(script, index);
      if (error) return error;
    }
  }
}
