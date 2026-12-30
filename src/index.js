// Bangla QR payload toolkit.
//
// Bangla QR is Bangladesh Bank's merchant-presented QR standard. It follows
// the EMVCo merchant-presented specification: the text inside the QR code is
// a chain of TLV fields (two-digit tag, two-digit length, value) ending in
// a CRC-16 checksum in tag 63.
//
// This file builds, parses and checks those payloads. It does not talk to
// any bank, wallet or switch, and it cannot make a merchant account. The
// merchant ID and scheme GUID inside a real code come from the acquirer
// (the bank, MFS or PSP that onboarded the merchant).

const textEncoder = new TextEncoder();

export class BanglaQrError extends Error {
  constructor(code, messageEn, messageBn, tag) {
    super(messageEn);
    this.name = "BanglaQrError";
    this.code = code;
    this.messageEn = messageEn;
    this.messageBn = messageBn;
    if (tag !== undefined) this.tag = tag;
  }
}

function fail(code, en, bn, tag) {
  throw new BanglaQrError(code, en, bn, tag);
}

// CRC-16/CCITT-FALSE: polynomial 0x1021, initial value 0xFFFF, no input or
// output reflection, no final XOR. This is the checksum EMVCo specifies.
// The checksum runs over the UTF-8 bytes of the payload, including the
// literal "6304" header of the CRC field itself.
export function crc16CcittFalse(text) {
  let crc = 0xffff;
  for (const byte of textEncoder.encode(text)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

// Lengths in EMVCo payloads count characters. We count Unicode code points,
// so a Bangla merchant name in the language template (tag 64) keeps a
// length our own parser can read back. Acquirer apps vary in how they treat
// non-ASCII text, which is why the main name field (tag 59) should stay in
// plain ASCII and the Bangla spelling belongs in tag 64.
function charLength(value) {
  return [...value].length;
}

export function encodeTlv(tag, value) {
  if (!/^\d{2}$/.test(tag)) {
    fail("bad-tag", `Tag must be two digits, got "${tag}".`, `ট্যাগ দুই অঙ্কের হতে হবে, পাওয়া গেছে "${tag}"।`, tag);
  }
  const text = String(value);
  const length = charLength(text);
  if (length > 99) {
    fail(
      "value-too-long",
      `Value for tag ${tag} is ${length} characters; a TLV field holds at most 99.`,
      `${tag} ট্যাগের মান ${length} অক্ষরের; একটি TLV ফিল্ডে সর্বোচ্চ ৯৯ অক্ষর ধরে।`,
      tag,
    );
  }
  return `${tag}${String(length).padStart(2, "0")}${text}`;
}

// Splits one level of TLV text into fields. Nested templates (merchant
// account, additional data, language) are decoded by parsePayload.
export function decodeTlv(text, contextTag) {
  const chars = [...String(text)];
  const fields = [];
  let index = 0;
  while (index < chars.length) {
    const where = contextTag ? ` inside tag ${contextTag}` : "";
    const whereBn = contextTag ? ` (${contextTag} ট্যাগের ভেতরে)` : "";
    if (index + 4 > chars.length) {
      fail(
        "truncated-field",
        `Payload ends in the middle of a field${where}, at character ${index}.`,
        `পেলোডের মাঝখানে একটি ফিল্ড অসম্পূর্ণ রয়ে গেছে${whereBn}, ${index} নম্বর অক্ষরে।`,
        contextTag,
      );
    }
    const tag = chars.slice(index, index + 2).join("");
    const lengthText = chars.slice(index + 2, index + 4).join("");
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) {
      fail(
        "bad-field-header",
        `Expected a two-digit tag and length${where} at character ${index}, found "${tag}${lengthText}".`,
        `${index} নম্বর অক্ষরে দুই অঙ্কের ট্যাগ ও দৈর্ঘ্য থাকার কথা${whereBn}, পাওয়া গেছে "${tag}${lengthText}"।`,
        contextTag,
      );
    }
    const length = Number(lengthText);
    const valueStart = index + 4;
    if (valueStart + length > chars.length) {
      fail(
        "truncated-value",
        `Tag ${tag}${where} says its value is ${length} characters, but the payload ends early.`,
        `${tag} ট্যাগ${whereBn} বলছে মান ${length} অক্ষরের, কিন্তু পেলোড আগেই শেষ হয়ে গেছে।`,
        tag,
      );
    }
    fields.push({
      tag,
      length,
      value: chars.slice(valueStart, valueStart + length).join(""),
      offset: index,
    });
    index = valueStart + length;
  }
  return fields;
}

const TEMPLATE_TAGS = new Set(["62", "64"]);
function isMerchantAccountTag(tag) {
  const n = Number(tag);
  return n >= 26 && n <= 51;
}

// Parses a payload into fields. Throws BanglaQrError when the TLV chain is
// broken. A wrong CRC does not throw; it is reported in the result, because
// looking at a damaged code is a normal use of a parser.
export function parsePayload(payload) {
  if (typeof payload !== "string" || payload.trim() === "") {
    fail("empty-payload", "Payload is empty.", "পেলোড খালি।");
  }
  const text = payload.trim();
  const fields = decodeTlv(text);
  for (const field of fields) {
    if (TEMPLATE_TAGS.has(field.tag) || isMerchantAccountTag(field.tag)) {
      try {
        field.children = decodeTlv(field.value, field.tag);
      } catch {
        field.children = null; // validatePayload reports this properly
      }
    }
  }
  const last = fields[fields.length - 1];
  const crcField = fields.find((f) => f.tag === "63");
  let crc = { present: false, valid: false, expected: null, actual: null };
  if (crcField) {
    const bodyEnd = [...text].length - 4;
    const expected = crc16CcittFalse([...text].slice(0, bodyEnd).join(""));
    crc = {
      present: true,
      valid: crcField === last && crcField.value.toUpperCase() === expected,
      expected,
      actual: crcField.value.toUpperCase(),
    };
  }
  const get = (tag) => fields.find((f) => f.tag === tag)?.value;
  const additional = fields.find((f) => f.tag === "62")?.children ?? [];
  const language = fields.find((f) => f.tag === "64")?.children ?? [];
  const child = (list, tag) => list.find((f) => f.tag === tag)?.value;
  return {
    raw: text,
    fields,
    crc,
    payloadFormat: get("00"),
    initiation: get("01"), // "11" static, "12" dynamic
    isDynamic: get("01") === "12",
    merchantAccounts: fields
      .filter((f) => isMerchantAccountTag(f.tag))
      .map((f) => ({
        tag: f.tag,
        guid: f.children ? child(f.children, "00") : undefined,
        data: Object.fromEntries((f.children ?? []).map((c) => [c.tag, c.value])),
      })),
    mcc: get("52"),
    currency: get("53"),
    amount: get("54"),
    tipIndicator: get("55"),
    fixedTip: get("56"),
    percentTip: get("57"),
    country: get("58"),
    merchantName: get("59"),
    merchantCity: get("60"),
    postalCode: get("61"),
    billNumber: child(additional, "01"),
    referenceLabel: child(additional, "05"),
    terminalLabel: child(additional, "07"),
    alternateName: child(language, "01"),
    alternateCity: child(language, "02"),
  };
}

function issue(code, en, bn, tag) {
  return tag === undefined ? { code, messageEn: en, messageBn: bn } : { code, messageEn: en, messageBn: bn, tag };
}

// Checks a payload the way a payer app would, and explains problems in
// English and Bangla. Returns { valid, errors, warnings, parsed }.
// Errors mean an app should refuse the code. Warnings are things that look
// off for a Bangladeshi merchant code but may still scan.
export function validatePayload(payload) {
  const errors = [];
  const warnings = [];
  let parsed = null;
  try {
    parsed = parsePayload(payload);
  } catch (error) {
    if (error instanceof BanglaQrError) {
      errors.push(issue(error.code, error.messageEn, error.messageBn, error.tag));
      return { valid: false, errors, warnings, parsed: null };
    }
    throw error;
  }

  const { fields } = parsed;
  const seen = new Set();
  for (const field of fields) {
    if (seen.has(field.tag)) {
      errors.push(issue("duplicate-tag", `Tag ${field.tag} appears more than once.`, `${field.tag} ট্যাগ একাধিকবার এসেছে।`, field.tag));
    }
    seen.add(field.tag);
    if ((TEMPLATE_TAGS.has(field.tag) || isMerchantAccountTag(field.tag)) && field.children === null) {
      errors.push(
        issue("bad-template", `Tag ${field.tag} should contain nested fields, but its value does not parse.`, `${field.tag} ট্যাগের ভেতরে ছোট ফিল্ড থাকার কথা, কিন্তু মানটি পড়া যাচ্ছে না।`, field.tag),
      );
    }
  }

  if (parsed.payloadFormat !== "01") {
    errors.push(issue("bad-format", 'Tag 00 (payload format) must be "01".', '০০ ট্যাগে (পেলোড ফরম্যাট) "01" থাকতে হবে।', "00"));
  }
  if (parsed.initiation !== "11" && parsed.initiation !== "12") {
    errors.push(
      issue("bad-initiation", 'Tag 01 must be "11" for a static code or "12" for a dynamic one.', '০১ ট্যাগে স্ট্যাটিক কোডের জন্য "11" আর ডায়নামিক কোডের জন্য "12" থাকতে হবে।', "01"),
    );
  }
  if (parsed.merchantAccounts.length === 0) {
    errors.push(
      issue("no-merchant-account", "No merchant account field (tags 26 to 51). A payer app has nowhere to send the money.", "মার্চেন্ট অ্যাকাউন্ট ফিল্ড নেই (২৬ থেকে ৫১ ট্যাগ)। টাকা কোথায় যাবে, অ্যাপ তা বুঝবে না।"),
    );
  }
  for (const account of parsed.merchantAccounts) {
    if (!account.guid) {
      errors.push(
        issue("no-guid", `Merchant account tag ${account.tag} has no scheme GUID in sub-tag 00.`, `${account.tag} ট্যাগের ভেতরে ০০ সাব-ট্যাগে স্কিম GUID নেই।`, account.tag),
      );
    }
  }
  if (!/^\d{4}$/.test(parsed.mcc ?? "")) {
    errors.push(issue("bad-mcc", "Tag 52 (merchant category code) must be four digits.", "৫২ ট্যাগে (মার্চেন্ট ক্যাটাগরি কোড) চার অঙ্ক থাকতে হবে।", "52"));
  } else if (parsed.mcc === "0000") {
    warnings.push(issue("mcc-unset", "Merchant category code is 0000, which means unspecified. Your acquirer can tell you the right code.", "মার্চেন্ট ক্যাটাগরি কোড 0000, মানে নির্দিষ্ট করা হয়নি। সঠিক কোডটি আপনার ব্যাংক বা ওয়ালেট কোম্পানি বলতে পারবে।", "52"));
  }
  if (!/^\d{3}$/.test(parsed.currency ?? "")) {
    errors.push(issue("bad-currency", "Tag 53 (currency) must be a three-digit ISO 4217 number. Taka is 050.", "৫৩ ট্যাগে (মুদ্রা) তিন অঙ্কের ISO 4217 নম্বর থাকতে হবে। টাকার নম্বর 050।", "53"));
  } else if (parsed.currency !== "050") {
    warnings.push(issue("currency-not-taka", `Currency is ${parsed.currency}, not 050 (taka). Fine for a foreign code, odd for a Bangladeshi shop.`, `মুদ্রা ${parsed.currency}, 050 (টাকা) নয়। বিদেশি কোডে ঠিক আছে, দেশি দোকানের কোডে এটা অস্বাভাবিক।`, "53"));
  }
  if (parsed.amount !== undefined) {
    if (!/^\d+(\.\d{1,2})?$/.test(parsed.amount) || Number(parsed.amount) <= 0) {
      errors.push(issue("bad-amount", `Amount "${parsed.amount}" is not a positive amount with at most two decimal places.`, `পরিমাণ "${parsed.amount}" ঠিক নয়; ধনাত্মক সংখ্যা হতে হবে, দশমিকের পর সর্বোচ্চ দুই ঘর।`, "54"));
    }
    if (parsed.initiation === "11") {
      warnings.push(issue("static-with-amount", "This is marked static (11) but carries an amount. Amounts belong in dynamic codes (12).", "কোডটি স্ট্যাটিক (11) চিহ্নিত, অথচ এতে পরিমাণ দেওয়া আছে। পরিমাণ থাকে ডায়নামিক কোডে (12)।", "54"));
    }
  } else if (parsed.initiation === "12") {
    warnings.push(issue("dynamic-without-amount", "This is marked dynamic (12) but has no amount. The payer will be asked to type one.", "কোডটি ডায়নামিক (12) চিহ্নিত, কিন্তু পরিমাণ নেই। যিনি টাকা দেবেন, তাঁকে পরিমাণ লিখতে হবে।", "01"));
  }
  if (!/^[A-Z]{2}$/.test(parsed.country ?? "")) {
    errors.push(issue("bad-country", "Tag 58 (country) must be a two-letter code. Bangladesh is BD.", "৫৮ ট্যাগে (দেশ) দুই অক্ষরের কোড থাকতে হবে। বাংলাদেশের কোড BD।", "58"));
  } else if (parsed.country !== "BD") {
    warnings.push(issue("country-not-bd", `Country is ${parsed.country}, not BD.`, `দেশের কোড ${parsed.country}, BD নয়।`, "58"));
  }
  if (!parsed.merchantName) {
    errors.push(issue("no-name", "Tag 59 (merchant name) is missing. Payers check this name before they confirm.", "৫৯ ট্যাগে মার্চেন্টের নাম নেই। টাকা দেওয়ার আগে মানুষ এই নামটাই দেখে নিশ্চিত হয়।", "59"));
  } else if (charLength(parsed.merchantName) > 25) {
    errors.push(issue("name-too-long", `Merchant name is ${charLength(parsed.merchantName)} characters; the limit is 25.`, `মার্চেন্টের নাম ${charLength(parsed.merchantName)} অক্ষরের; সীমা ২৫।`, "59"));
  }
  if (!parsed.merchantCity) {
    errors.push(issue("no-city", "Tag 60 (merchant city) is missing.", "৬০ ট্যাগে মার্চেন্টের শহর নেই।", "60"));
  } else if (charLength(parsed.merchantCity) > 15) {
    errors.push(issue("city-too-long", `Merchant city is ${charLength(parsed.merchantCity)} characters; the limit is 15.`, `শহরের নাম ${charLength(parsed.merchantCity)} অক্ষরের; সীমা ১৫।`, "60"));
  }
  if (!parsed.crc.present) {
    errors.push(issue("no-crc", "No CRC checksum (tag 63). Payer apps refuse codes without one.", "CRC চেকসাম নেই (৬৩ ট্যাগ)। চেকসাম ছাড়া কোড অ্যাপ নেবে না।", "63"));
  } else if (fields[fields.length - 1].tag !== "63") {
    errors.push(issue("crc-not-last", "The CRC field (tag 63) must be the last field in the payload.", "CRC ফিল্ড (৬৩ ট্যাগ) পেলোডের একদম শেষে থাকতে হবে।", "63"));
  } else if (!parsed.crc.valid) {
    errors.push(
      issue(
        "bad-crc",
        `CRC does not match. The code carries ${parsed.crc.actual}, the payload computes to ${parsed.crc.expected}. Something in the code was changed or copied wrong.`,
        `CRC মিলছে না। কোডে আছে ${parsed.crc.actual}, হিসাব করে পাওয়া যাচ্ছে ${parsed.crc.expected}। কোডের কিছু বদলানো হয়েছে, নয়তো কপি করতে ভুল হয়েছে।`,
        "63",
      ),
    );
  }

  return { valid: errors.length === 0, errors, warnings, parsed };
}

function requireText(value, labelEn, labelBn, maxLength, tag) {
  const text = value === undefined || value === null ? "" : String(value).trim();
  if (text === "") {
    fail("missing-field", `${labelEn} is required.`, `${labelBn} দিতেই হবে।`, tag);
  }
  if (maxLength && charLength(text) > maxLength) {
    fail("field-too-long", `${labelEn} is ${charLength(text)} characters; the limit is ${maxLength}.`, `${labelBn} ${charLength(text)} অক্ষরের; সীমা ${maxLength}।`, tag);
  }
  return text;
}

export function formatAmount(amount) {
  const text = String(amount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
    fail("bad-amount", `Amount "${amount}" is not a positive amount with at most two decimal places.`, `পরিমাণ "${amount}" ঠিক নয়; ধনাত্মক সংখ্যা হতে হবে, দশমিকের পর সর্বোচ্চ দুই ঘর।`, "54");
  }
  if (text.length > 13) {
    fail("bad-amount", "Amount is longer than 13 characters, which the format does not allow.", "পরিমাণ ১৩ অক্ষরের বেশি, ফরম্যাটে এত লম্বা পরিমাণ চলে না।", "54");
  }
  const [whole, fraction = ""] = text.split(".");
  return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
}

const ADDITIONAL_DATA_KEYS = {
  billNumber: "01",
  mobileNumber: "02",
  storeLabel: "03",
  loyaltyNumber: "04",
  referenceLabel: "05",
  customerLabel: "06",
  terminalLabel: "07",
  purpose: "08",
};

function encodeTemplate(tag, entries) {
  const body = entries
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== "")
    .map(([subTag, value]) => encodeTlv(subTag, String(value)))
    .join("");
  return body === "" ? "" : encodeTlv(tag, body);
}

// Builds a payload from merchant details.
//
// Required: merchantName, merchantCity, and either
//   { guid, merchantId }                     one account, the common case
//   { merchantAccounts: [{ tag, guid, data }] }   full control
// The guid and merchantId are issued by the acquirer. If you already have
// an issued static code, parsePayload shows you both values, and
// toDynamic() below is usually the safer route.
//
// Giving an amount makes the code dynamic (tag 01 = "12"); leaving it out
// makes a static code ("11") the payer fills in.
export function buildPayload(options = {}) {
  const merchantName = requireText(options.merchantName, "Merchant name", "মার্চেন্টের নাম", 25, "59");
  const merchantCity = requireText(options.merchantCity, "Merchant city", "মার্চেন্টের শহর", 15, "60");
  const mcc = options.mcc === undefined ? "0000" : String(options.mcc);
  if (!/^\d{4}$/.test(mcc)) {
    fail("bad-mcc", "Merchant category code must be four digits.", "মার্চেন্ট ক্যাটাগরি কোড চার অঙ্কের হতে হবে।", "52");
  }
  const currency = options.currency === undefined ? "050" : String(options.currency);
  if (!/^\d{3}$/.test(currency)) {
    fail("bad-currency", "Currency must be a three-digit ISO 4217 number. Taka is 050.", "মুদ্রা তিন অঙ্কের ISO 4217 নম্বর হতে হবে। টাকার নম্বর 050।", "53");
  }
  const country = options.country === undefined ? "BD" : String(options.country).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    fail("bad-country", "Country must be a two-letter code. Bangladesh is BD.", "দেশের কোড দুই অক্ষরের হতে হবে। বাংলাদেশের কোড BD।", "58");
  }

  let accounts = options.merchantAccounts;
  if (!accounts) {
    const guid = requireText(options.guid, "Scheme GUID", "স্কিম GUID", 32, "26");
    const merchantId = requireText(options.merchantId, "Merchant ID", "মার্চেন্ট আইডি", 32, "26");
    accounts = [{ tag: options.accountTag ?? "26", guid, data: { "01": merchantId } }];
  }
  if (!Array.isArray(accounts) || accounts.length === 0) {
    fail("no-merchant-account", "At least one merchant account is required.", "অন্তত একটি মার্চেন্ট অ্যাকাউন্ট দিতে হবে।");
  }
  const accountTags = accounts.map((account) => String(account.tag ?? "26"));
  if (new Set(accountTags).size !== accountTags.length) {
    fail("duplicate-tag", "Two merchant accounts share the same tag. Each account needs its own tag between 26 and 51.", "দুটি মার্চেন্ট অ্যাকাউন্টে একই ট্যাগ দেওয়া হয়েছে। প্রতিটি অ্যাকাউন্টের আলাদা ট্যাগ লাগবে, ২৬ থেকে ৫১-এর মধ্যে।");
  }
  const accountFields = accounts.map((account) => {
    const tag = String(account.tag ?? "26");
    if (!isMerchantAccountTag(tag)) {
      fail("bad-account-tag", `Merchant account tag must be between 26 and 51, got "${tag}".`, `মার্চেন্ট অ্যাকাউন্ট ট্যাগ ২৬ থেকে ৫১-এর মধ্যে হতে হবে, পাওয়া গেছে "${tag}"।`, tag);
    }
    const guid = requireText(account.guid, "Scheme GUID", "স্কিম GUID", 32, tag);
    const entries = [["00", guid], ...Object.entries(account.data ?? {})];
    return encodeTemplate(tag, entries);
  });

  const hasAmount = options.amount !== undefined && options.amount !== null && options.amount !== "";
  const parts = [
    encodeTlv("00", "01"),
    encodeTlv("01", hasAmount ? "12" : "11"),
    ...accountFields,
    encodeTlv("52", mcc),
    encodeTlv("53", currency),
  ];
  if (hasAmount) parts.push(encodeTlv("54", formatAmount(options.amount)));
  if (options.tipIndicator !== undefined) {
    const tip = String(options.tipIndicator);
    if (!["01", "02", "03"].includes(tip)) {
      fail("bad-tip", 'Tip indicator must be "01" (payer enters), "02" (fixed) or "03" (percentage).', 'টিপ নির্দেশক হতে হবে "01" (ক্রেতা লিখবেন), "02" (নির্দিষ্ট) বা "03" (শতাংশ)।', "55");
    }
    parts.push(encodeTlv("55", tip));
    if (tip === "02") parts.push(encodeTlv("56", formatAmount(requireText(options.fixedTip, "Fixed tip", "নির্দিষ্ট টিপ", 13, "56"))));
    if (tip === "03") {
      const percent = String(options.percentTip ?? "");
      if (!/^\d+(\.\d{1,2})?$/.test(percent) || Number(percent) <= 0 || Number(percent) > 100) {
        fail("bad-tip", "Percentage tip must be between 0 and 100.", "শতাংশ টিপ ০ থেকে ১০০-এর মধ্যে হতে হবে।", "57");
      }
      parts.push(encodeTlv("57", percent));
    }
  }
  parts.push(encodeTlv("58", country), encodeTlv("59", merchantName), encodeTlv("60", merchantCity));
  if (options.postalCode) parts.push(encodeTlv("61", String(options.postalCode)));

  const additional = Object.entries(ADDITIONAL_DATA_KEYS).map(([key, subTag]) => [subTag, options[key]]);
  const additionalField = encodeTemplate("62", additional);
  if (additionalField) parts.push(additionalField);

  if (options.alternateName || options.alternateCity) {
    const languageField = encodeTemplate("64", [
      ["00", options.language ?? "bn"],
      ["01", options.alternateName],
      ["02", options.alternateCity],
    ]);
    parts.push(languageField);
  }

  const body = `${parts.join("")}6304`;
  return body + crc16CcittFalse(body);
}

// Turns an issued static code into a per-bill dynamic one: same merchant
// account fields, new amount and references, fresh CRC. This is the route
// most shops want, because the account fields stay exactly as the acquirer
// issued them.
export function toDynamic(payload, { amount, billNumber, referenceLabel, terminalLabel } = {}) {
  const parsed = parsePayload(payload);
  const check = validatePayload(payload);
  if (!check.valid) {
    const first = check.errors[0];
    fail(first.code, `Refusing to rebuild a broken code: ${first.messageEn}`, `ভাঙা কোড থেকে নতুন কোড বানানো যাবে না: ${first.messageBn}`, first.tag);
  }
  if (amount === undefined) {
    fail("bad-amount", "toDynamic needs an amount.", "ডায়নামিক কোড বানাতে পরিমাণ লাগবে।", "54");
  }
  return buildPayload({
    merchantAccounts: parsed.merchantAccounts.map((account) => ({
      tag: account.tag,
      guid: account.guid,
      data: Object.fromEntries(Object.entries(account.data).filter(([subTag]) => subTag !== "00")),
    })),
    mcc: parsed.mcc,
    currency: parsed.currency,
    country: parsed.country,
    merchantName: parsed.merchantName,
    merchantCity: parsed.merchantCity,
    postalCode: parsed.postalCode,
    amount,
    billNumber: billNumber ?? parsed.billNumber,
    referenceLabel: referenceLabel ?? parsed.referenceLabel,
    terminalLabel: terminalLabel ?? parsed.terminalLabel,
    alternateName: parsed.alternateName,
    alternateCity: parsed.alternateCity,
  });
}

// The reverse: drop the amount and bill references from a dynamic code to
// get a printable static one for the same merchant.
export function toStatic(payload) {
  const parsed = parsePayload(payload);
  const check = validatePayload(payload);
  if (!check.valid) {
    const first = check.errors[0];
    fail(first.code, `Refusing to rebuild a broken code: ${first.messageEn}`, `ভাঙা কোড থেকে নতুন কোড বানানো যাবে না: ${first.messageBn}`, first.tag);
  }
  return buildPayload({
    merchantAccounts: parsed.merchantAccounts.map((account) => ({
      tag: account.tag,
      guid: account.guid,
      data: Object.fromEntries(Object.entries(account.data).filter(([subTag]) => subTag !== "00")),
    })),
    mcc: parsed.mcc,
    currency: parsed.currency,
    country: parsed.country,
    merchantName: parsed.merchantName,
    merchantCity: parsed.merchantCity,
    postalCode: parsed.postalCode,
    alternateName: parsed.alternateName,
    alternateCity: parsed.alternateCity,
  });
}

const FIELD_LABELS = {
  "00": ["Payload format", "পেলোড ফরম্যাট"],
  "01": ["Code type", "কোডের ধরন"],
  "52": ["Merchant category (MCC)", "মার্চেন্ট ক্যাটাগরি (MCC)"],
  "53": ["Currency", "মুদ্রা"],
  "54": ["Amount", "পরিমাণ"],
  "55": ["Tip indicator", "টিপ নির্দেশক"],
  "56": ["Fixed tip", "নির্দিষ্ট টিপ"],
  "57": ["Percentage tip", "শতাংশ টিপ"],
  "58": ["Country", "দেশ"],
  "59": ["Merchant name", "মার্চেন্টের নাম"],
  "60": ["Merchant city", "মার্চেন্টের শহর"],
  "61": ["Postal code", "পোস্টাল কোড"],
  "62": ["Additional data", "অতিরিক্ত তথ্য"],
  "63": ["CRC checksum", "CRC চেকসাম"],
  "64": ["Alternate language name", "অন্য ভাষায় নাম"],
};

// Plain-language lines describing a payload, for showing a merchant what a
// scanned code actually says before they print or pay against it.
export function describePayload(payload, language = "en") {
  const bn = language === "bn";
  const parsed = parsePayload(payload);
  const lines = [];
  for (const field of parsed.fields) {
    let label;
    let value = field.value;
    if (isMerchantAccountTag(field.tag)) {
      label = bn ? `মার্চেন্ট অ্যাকাউন্ট (ট্যাগ ${field.tag})` : `Merchant account (tag ${field.tag})`;
      const account = parsed.merchantAccounts.find((a) => a.tag === field.tag);
      const rest = Object.entries(account.data)
        .filter(([subTag]) => subTag !== "00")
        .map(([subTag, v]) => `${subTag}: ${v}`)
        .join(", ");
      value = `GUID ${account.guid ?? "?"}${rest ? `, ${rest}` : ""}`;
    } else if (field.tag === "01") {
      label = FIELD_LABELS[field.tag][bn ? 1 : 0];
      value = field.value === "12" ? (bn ? "ডায়নামিক (পরিমাণসহ)" : "dynamic (amount included)") : bn ? "স্ট্যাটিক (পরিমাণ ছাড়া)" : "static (payer enters amount)";
    } else if (field.tag === "53") {
      label = FIELD_LABELS[field.tag][bn ? 1 : 0];
      value = field.value === "050" ? (bn ? "050 (টাকা)" : "050 (taka)") : field.value;
    } else if (field.tag === "62" || field.tag === "64") {
      label = FIELD_LABELS[field.tag][bn ? 1 : 0];
      value = (field.children ?? []).map((c) => `${c.tag}: ${c.value}`).join(", ");
    } else {
      label = (FIELD_LABELS[field.tag] ?? [`Tag ${field.tag}`, `ট্যাগ ${field.tag}`])[bn ? 1 : 0];
    }
    lines.push(`${label}: ${value}`);
  }
  lines.push(
    parsed.crc.valid
      ? bn
        ? "CRC ঠিক আছে, কোডটি বদলানো হয়নি।"
        : "CRC matches, the code has not been altered."
      : bn
        ? "CRC মিলছে না, কোডটি বদলানো হয়েছে বা ভুল কপি হয়েছে।"
        : "CRC does not match, the code was altered or copied wrong.",
  );
  return lines;
}
