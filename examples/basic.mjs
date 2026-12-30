import { buildPayload, describePayload, toDynamic, validatePayload } from "../src/index.js";

// Placeholder GUID and merchant ID. A real shop gets both from its bank,
// MFS or PSP when it is onboarded as a merchant.
const staticCode = buildPayload({
  guid: "com.example.pay",
  merchantId: "MRC-100234",
  merchantName: "RAHIM STORE",
  alternateName: "রহিম স্টোর",
  merchantCity: "DHAKA",
  mcc: "5411",
});
console.log("Static code for the counter:");
console.log(staticCode);

// Same merchant, one bill: amount and invoice number go in, CRC is redone.
const billCode = toDynamic(staticCode, { amount: "250.00", billNumber: "INV-42" });
console.log("\nDynamic code for one bill:");
console.log(billCode);
console.log("\nWhat a payer app reads from it:");
console.log(describePayload(billCode, "en").join("\n"));

console.log("\nValid?", validatePayload(billCode).valid);
