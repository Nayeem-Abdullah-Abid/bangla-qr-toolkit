import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BanglaQrError,
  buildPayload,
  crc16CcittFalse,
  decodeTlv,
  describePayload,
  encodeTlv,
  formatAmount,
  parsePayload,
  toDynamic,
  toStatic,
  validatePayload,
} from "../src/index.js";

// Invented example merchant. The GUID and ID are placeholders, not a real
// acquirer's values.
const shop = {
  guid: "com.example.pay",
  merchantId: "MRC-100234",
  merchantName: "RAHIM STORE",
  merchantCity: "DHAKA",
  mcc: "5411",
};

test("crc16 matches the standard check value", () => {
  // CRC-16/CCITT-FALSE of "123456789" is 0x29B1 by definition.
  assert.equal(crc16CcittFalse("123456789"), "29B1");
  assert.equal(crc16CcittFalse(""), "FFFF");
});

test("tlv encode and decode round trip", () => {
  assert.equal(encodeTlv("59", "RAHIM STORE"), "5911RAHIM STORE");
  assert.deepEqual(
    decodeTlv("000201010211").map((f) => [f.tag, f.value]),
    [
      ["00", "01"],
      ["01", "11"],
    ],
  );
  assert.throws(() => encodeTlv("5", "x"), BanglaQrError);
  assert.throws(() => decodeTlv("5905ABC"), BanglaQrError);
  assert.throws(() => decodeTlv("59XXABCDE"), BanglaQrError);
});

test("static payload builds, parses and validates", () => {
  const payload = buildPayload(shop);
  const parsed = parsePayload(payload);
  assert.equal(parsed.initiation, "11");
  assert.equal(parsed.isDynamic, false);
  assert.equal(parsed.merchantName, "RAHIM STORE");
  assert.equal(parsed.merchantCity, "DHAKA");
  assert.equal(parsed.currency, "050");
  assert.equal(parsed.country, "BD");
  assert.equal(parsed.merchantAccounts[0].guid, "com.example.pay");
  assert.equal(parsed.merchantAccounts[0].data["01"], "MRC-100234");
  assert.equal(parsed.crc.valid, true);
  const result = validatePayload(payload);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(result.warnings.length, 0);
});

test("amount makes the code dynamic and is formatted to two decimals", () => {
  const payload = buildPayload({ ...shop, amount: "250", billNumber: "INV-42" });
  const parsed = parsePayload(payload);
  assert.equal(parsed.initiation, "12");
  assert.equal(parsed.amount, "250.00");
  assert.equal(parsed.billNumber, "INV-42");
  assert.equal(validatePayload(payload).valid, true);
  assert.equal(formatAmount("007.5"), "7.50");
  assert.throws(() => formatAmount("0"), BanglaQrError);
  assert.throws(() => formatAmount("10.999"), BanglaQrError);
  assert.throws(() => formatAmount("-5"), BanglaQrError);
});

test("tampering with the amount breaks the CRC and validation says so in both languages", () => {
  const payload = buildPayload({ ...shop, amount: "250.00" });
  const tampered = payload.replace("250.00", "950.00");
  const result = validatePayload(tampered);
  assert.equal(result.valid, false);
  const crcError = result.errors.find((e) => e.code === "bad-crc");
  assert.ok(crcError);
  assert.match(crcError.messageEn, /CRC does not match/);
  assert.match(crcError.messageBn, /CRC/);
});

test("toDynamic keeps the issued account fields and adds amount and reference", () => {
  const staticPayload = buildPayload(shop);
  const dynamic = toDynamic(staticPayload, { amount: 120.5, referenceLabel: "ORDER-7" });
  const parsed = parsePayload(dynamic);
  assert.equal(parsed.amount, "120.50");
  assert.equal(parsed.referenceLabel, "ORDER-7");
  assert.equal(parsed.merchantAccounts[0].data["01"], "MRC-100234");
  assert.equal(validatePayload(dynamic).valid, true);
  // And back again: static form has no amount and no bill fields.
  const back = parsePayload(toStatic(dynamic));
  assert.equal(back.initiation, "11");
  assert.equal(back.amount, undefined);
  assert.equal(back.referenceLabel, undefined);
});

test("toDynamic refuses a code whose CRC is already broken", () => {
  const payload = buildPayload(shop).replace("RAHIM", "KARIM");
  assert.throws(() => toDynamic(payload, { amount: 10 }), BanglaQrError);
});

test("validation catches missing fields, duplicates and truncation", () => {
  assert.equal(validatePayload("").valid, false);
  assert.equal(validatePayload("000201").valid, false);
  const truncated = validatePayload("00020101021");
  assert.equal(truncated.valid, false);
  assert.equal(truncated.parsed, null);

  const payload = buildPayload(shop);
  const duplicate = payload.replace("5802BD", "5802BD5802BD");
  const result = validatePayload(duplicate);
  assert.ok(result.errors.some((e) => e.code === "duplicate-tag"));
});

test("warnings flag a non-taka currency and an unset MCC without failing", () => {
  const payload = buildPayload({ guid: "com.example.pay", merchantId: "X1", merchantName: "A SHOP", merchantCity: "KHULNA", currency: "840" });
  const result = validatePayload(payload);
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some((w) => w.code === "currency-not-taka"));
  assert.ok(result.warnings.some((w) => w.code === "mcc-unset"));
});

test("build rejects over-long names and bad inputs with Bangla messages", () => {
  assert.throws(
    () => buildPayload({ ...shop, merchantName: "A".repeat(26) }),
    (error) => error instanceof BanglaQrError && error.code === "field-too-long" && error.messageBn.length > 0,
  );
  assert.throws(() => buildPayload({ merchantName: "X", merchantCity: "Y" }), BanglaQrError); // no guid/id
  assert.throws(() => buildPayload({ ...shop, mcc: "54" }), BanglaQrError);
  assert.throws(() => buildPayload({ ...shop, amount: "abc" }), BanglaQrError);
});

test("Bangla alternate name survives the round trip", () => {
  const payload = buildPayload({ ...shop, alternateName: "রহিম স্টোর", alternateCity: "ঢাকা" });
  const parsed = parsePayload(payload);
  assert.equal(parsed.alternateName, "রহিম স্টোর");
  assert.equal(parsed.alternateCity, "ঢাকা");
  assert.equal(parsed.crc.valid, true);
  assert.equal(validatePayload(payload).valid, true);
});

test("multiple merchant accounts and tip fields", () => {
  const payload = buildPayload({
    merchantName: "CAFE MOCHA",
    merchantCity: "CHATTOGRAM",
    mcc: "5812",
    amount: "400.00",
    tipIndicator: "03",
    percentTip: "5",
    merchantAccounts: [
      { tag: "26", guid: "com.example.bank", data: { "01": "ACC-1" } },
      { tag: "27", guid: "com.example.wallet", data: { "01": "WAL-9" } },
    ],
  });
  const parsed = parsePayload(payload);
  assert.equal(parsed.merchantAccounts.length, 2);
  assert.equal(parsed.percentTip, "5");
  assert.equal(validatePayload(payload).valid, true);
});

test("describePayload explains a code in English and Bangla", () => {
  const payload = buildPayload({ ...shop, amount: "99.00" });
  const en = describePayload(payload, "en").join("\n");
  assert.match(en, /Merchant name: RAHIM STORE/);
  assert.match(en, /CRC matches/);
  const bn = describePayload(payload, "bn").join("\n");
  assert.match(bn, /মার্চেন্টের নাম: RAHIM STORE/);
  assert.match(bn, /পরিমাণ: 99\.00/);
});

test("demo copy of the library is identical to src", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const demo = readFileSync(new URL("../docs/bangla-qr.js", import.meta.url), "utf8");
  assert.equal(demo, src, "run npm run build:demo after changing src/index.js");
});
