#include "fixed_curve.h"

// Products are bounded by supply^2 * (linear + quadratic), which fits 320 bits.
// 32-bit limbs let the freestanding RV64 build use ordinary 64-bit operations.
enum { WIDE_LIMBS = 10 };
typedef struct { uint32_t limb[WIDE_LIMBS]; } wide;

static __uint128_t read_le(const uint8_t *data, size_t length) {
  __uint128_t value = 0;
  while (length) value = (value << 8) | data[--length];
  return value;
}

static int valid(const brant_fixed_curve *terms) {
  return terms->supply && terms->capacity_floor &&
    (terms->linear_reserve || terms->quadratic_reserve) &&
    terms->linear_reserve <= UINT64_MAX - terms->capacity_floor &&
    terms->quadratic_reserve <= UINT64_MAX - terms->capacity_floor - terms->linear_reserve;
}

int brant_fixed_curve_decode(const uint8_t *data, size_t length, brant_fixed_curve *terms) {
  if (length != BRANT_FIXED_CURVE_TERMS_LENGTH || data[0] != 1) return 1;
  const brant_fixed_curve decoded = {
    .supply = read_le(data + 1, 16),
    .linear_reserve = (uint64_t)read_le(data + 17, 8),
    .quadratic_reserve = (uint64_t)read_le(data + 25, 8),
    .capacity_floor = (uint64_t)read_le(data + 33, 8),
  };
  if (!valid(&decoded)) return 1;
  *terms = decoded;
  return 0;
}

static wide from_amount(__uint128_t amount) {
  wide result = {0};
  for (size_t i = 0; i < 4; i++, amount >>= 32) result.limb[i] = (uint32_t)amount;
  return result;
}

static wide multiply(const wide *a, size_t a_length, const wide *b, size_t b_length) {
  wide product = {0};
  for (size_t i = 0; i < a_length; i++) {
    uint64_t carry = 0;
    for (size_t j = 0; j < b_length; j++) {
      const uint64_t part = (uint64_t)a->limb[i] * b->limb[j] + product.limb[i + j] + carry;
      product.limb[i + j] = (uint32_t)part;
      carry = part >> 32;
    }
    product.limb[i + b_length] = (uint32_t)carry;
  }
  return product;
}

static wide add(const wide *a, const wide *b) {
  wide sum;
  uint64_t carry = 0;
  for (size_t i = 0; i < WIDE_LIMBS; i++) {
    const uint64_t part = (uint64_t)a->limb[i] + b->limb[i] + carry;
    sum.limb[i] = (uint32_t)part;
    carry = part >> 32;
  }
  return sum;
}

static int subtract_if_possible(wide *remainder, const wide *divisor) {
  wide difference;
  uint64_t borrow = 0;
  for (size_t i = 0; i < WIDE_LIMBS; i++) {
    const uint64_t minuend = remainder->limb[i];
    const uint64_t subtrahend = (uint64_t)divisor->limb[i] + borrow;
    difference.limb[i] = (uint32_t)(minuend - subtrahend);
    borrow = minuend < subtrahend;
  }
  if (borrow) return 0;
  *remainder = difference;
  return 1;
}

static uint64_t quotient_u64(wide remainder, const wide *denominator) {
  wide divisor = {0};
  // Align supply^2 with the highest possible quotient bit (63).
  for (size_t i = 0; i < 8; i++) {
    divisor.limb[i + 1] |= denominator->limb[i] << 31;
    divisor.limb[i + 2] |= denominator->limb[i] >> 1;
  }
  uint64_t quotient = 0;
  for (uint64_t bit = (uint64_t)1 << 63; bit; bit >>= 1) {
    if (subtract_if_possible(&remainder, &divisor)) quotient |= bit;
    for (size_t i = 0; i < WIDE_LIMBS - 1; i++) {
      divisor.limb[i] = (divisor.limb[i] >> 1) | (divisor.limb[i + 1] << 31);
    }
    divisor.limb[WIDE_LIMBS - 1] >>= 1;
  }
  return quotient;
}

int brant_fixed_curve_reserve(const brant_fixed_curve *terms, __uint128_t sold, uint64_t *reserve) {
  if (!valid(terms) || sold > terms->supply) return 1;
  if (sold == 0 || sold == terms->supply) {
    *reserve = sold ? terms->linear_reserve + terms->quadratic_reserve : 0;
    return 0;
  }
  const wide x = from_amount(sold);
  const wide supply = from_amount(terms->supply);
  const wide linear = from_amount(terms->linear_reserve);
  const wide quadratic = from_amount(terms->quadratic_reserve);
  const wide linear_part = multiply(&linear, 2, &supply, 4);
  const wide quadratic_part = multiply(&quadratic, 2, &x, 4);
  const wide scaled = add(&linear_part, &quadratic_part);
  const wide numerator = multiply(&scaled, 6, &x, 4);
  const wide denominator = multiply(&supply, 4, &supply, 4);
  *reserve = quotient_u64(numerator, &denominator);
  return 0;
}
