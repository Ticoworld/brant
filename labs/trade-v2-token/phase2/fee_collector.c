#include "fee_collector.h"

static int spend_credit(const uint8_t *script, size_t index, const uint8_t *header, uint64_t size) {
  if (size == COLLECTOR_WITNESS || (size - COLLECTOR_WITNESS) % COLLECTOR_ROW) return 52;
  __uint128_t sum = 0;
  uint64_t previous = 0;
  for (size_t offset = COLLECTOR_WITNESS; offset < size; offset += COLLECTOR_ROW) {
    uint8_t row[COLLECTOR_ROW];
    if (!collector_read(index, offset, row, sizeof(row))) return 52;
    const uint32_t payer = collector_index(row);
    const uint64_t key = (uint64_t)payer * 2 + row[4];
    const uint64_t value = rd(row + 5);
    uint64_t ignored;
    if (!value || row[4] > 1 || payer == index || (offset != COLLECTOR_WITNESS && key <= previous) ||
        phase2_capacity(payer, CKB_SOURCE_INPUT, &ignored)) return 52;
    previous = key;
    sum += value;
  }
  const uint32_t output = collector_index(header + 21);
  uint8_t before[36], expected[COLLECTOR_SCRIPT], actual[COLLECTOR_SCRIPT];
  uint64_t length = sizeof(before), in_capacity, out_capacity;
  if (ckb_load_input_by_field(before, &length, 0, index, CKB_SOURCE_INPUT, CKB_INPUT_FIELD_OUT_POINT) ||
      length != sizeof(before) || phase2_capacity(index, CKB_SOURCE_INPUT, &in_capacity) ||
      phase2_capacity(output, CKB_SOURCE_OUTPUT, &out_capacity) || (__uint128_t)out_capacity != in_capacity + sum ||
      !plain(output, CKB_SOURCE_OUTPUT) || bytes(NULL, 0, output, CKB_SOURCE_OUTPUT)) return 53;
  memcpy(expected, script, sizeof(expected));
  blake2b_state state;
  blake2b_init(&state, 32);
  blake2b_update(&state, before, sizeof(before));
  blake2b_final(&state, expected + COLLECTOR_HEADER + 33, 32);
  return !field(actual, sizeof(actual), output, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK) &&
    !memcmp(actual, expected, sizeof(expected)) ? 0 : 53;
}

int main(void) {
  uint8_t script[COLLECTOR_SCRIPT], self[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) || size != sizeof(script) || script[48] != 2 ||
      script[COLLECTOR_HEADER] != COLLECTOR_VERSION) return 50;
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 50;
  for (size_t index = 0; ; index++) {
    uint8_t lock[32];
    const int status = field(lock, sizeof(lock), index, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH);
    if (status == CKB_INDEX_OUT_OF_BOUND) return 0;
    if (status) return 50;
    if (memcmp(self, lock, sizeof(self))) continue;
    uint8_t witness[COLLECTOR_WITNESS];
    if (!plain(index, CKB_SOURCE_INPUT) || bytes(NULL, 0, index, CKB_SOURCE_INPUT) ||
        !collector_header(index, witness, &size)) return 51;
    if (witness[20] == 1) {
      const uint32_t authorizer = collector_index(witness + 21);
      if (size != sizeof(witness) || authorizer == index ||
          !lock_is(authorizer, CKB_SOURCE_INPUT, script + COLLECTOR_HEADER + 1)) return 51;
    } else {
      if (witness[20]) return 51;
      const int error = spend_credit(script, index, witness, size);
      if (error) return error;
    }
  }
}
