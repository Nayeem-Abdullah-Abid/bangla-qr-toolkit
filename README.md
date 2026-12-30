# bangla-qr-toolkit

Build, parse and validate Bangla QR merchant payment codes in JavaScript. No dependencies, works in Node and in the browser, and every error comes back in Bangla and English.

বাংলা QR পেমেন্ট কোড বানানো, স্ক্যান করা কোড পড়া আর যাচাই করার লাইব্রেরি। দোকানদার আর ডেভেলপার, দুজনের কাজেই লাগবে।

Bangla QR is Bangladesh Bank's national QR standard for retail payments. It follows the EMVCo merchant-presented specification, so the text inside the QR image is a chain of TLV fields (two-digit tag, two-digit length, value) ending in a CRC-16 checksum. A customer scans one code with any participating bank or wallet app, and the payment routes over NPSB. This library handles that payload text. Turning the text into a QR image is a separate step; the demo page in `docs/` shows one way.

## What it does

- `buildPayload` makes a static code for the counter, or a dynamic one with an amount and bill number when you pass `amount`.
- `parsePayload` reads a scanned code back into named fields: merchant name, city, amount, account GUID and ID, bill and reference labels, the Bangla alternate name.
- `validatePayload` checks a code the way a payer app would and explains each problem in Bangla and English. It catches a broken CRC, which is how you tell a code was edited after it was issued.
- `toDynamic` takes an issued static code and produces a per-bill code with the same account fields, a new amount and a fresh CRC. `toStatic` goes the other way.
- `describePayload` prints a code in plain language, in English or Bangla, so a merchant can see what a sticker on their counter actually says.

## Install

```sh
npm install bangla-qr-toolkit
```

Or copy `src/index.js` into your project. It is one file with no dependencies. TypeScript types are in `src/index.d.ts`.

## Use

```js
import { buildPayload, parsePayload, toDynamic, validatePayload } from "bangla-qr-toolkit";

// The GUID and merchant ID come from the acquirer (bank, MFS or PSP) that
// onboarded the merchant. The values below are placeholders.
const staticCode = buildPayload({
  guid: "com.example.pay",
  merchantId: "MRC-100234",
  merchantName: "RAHIM STORE",
  alternateName: "রহিম স্টোর",
  merchantCity: "DHAKA",
  mcc: "5411",
});

// One bill, same merchant: amount and invoice number in, CRC redone.
const billCode = toDynamic(staticCode, { amount: "250.00", billNumber: "INV-42" });

const check = validatePayload(billCode);
console.log(check.valid); // true

const parsed = parsePayload(billCode);
console.log(parsed.merchantName, parsed.amount); // RAHIM STORE 250.00
```

If a shop already has an issued code, scan it with any QR reader app, paste the text into `parsePayload`, and you get the GUID and merchant ID the acquirer assigned. From there `toDynamic` is the safe way to make bill-wise codes, because the account fields stay exactly as issued.

## Demo page

`docs/index.html` is a small page with a generator form (with QR image download) and a parser. Open it in a browser, or serve the `docs/` folder with GitHub Pages. The QR image is drawn by the `qrcode` browser library loaded from a CDN, so the image part needs internet; payload building and parsing work offline.

## Fields

The builder writes the EMVCo fields a Bangladeshi merchant code needs: payload format (00), static or dynamic (01), merchant account templates (26–51, with the scheme GUID in sub-tag 00), merchant category code (52), currency (53, taka is `050`), amount (54), tip fields (55–57), country (58, `BD`), merchant name (59, up to 25 characters), city (60, up to 15), postal code (61), additional data (62: bill number, reference label, terminal label and friends) and the alternate-language name template (64), which is where the Bangla spelling of the shop name goes.

Lengths count Unicode code points. Keep the main name in tag 59 in plain ASCII, since acquirer apps differ in how they treat non-ASCII text there, and put the Bangla name in tag 64.

## Before you print a code

Merchant IDs are issued by the acquirer. A payload you build yourself may not be accepted by a given bank or wallet app, and this library cannot open a merchant account for you. If your provider issued you a code, use that code; use this tool to check it, or to derive per-bill dynamic codes from it, and test with a small amount before printing anything. This is an independent open-source tool, not an official Bangladesh Bank product.

## Tests

```sh
npm test
npm run example
```

## License

MIT
