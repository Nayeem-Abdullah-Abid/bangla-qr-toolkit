import { buildPayload, describePayload, validatePayload } from "./bangla-qr.js";

const $ = (id) => document.getElementById(id);

$("genForm").addEventListener("submit", (event) => {
  event.preventDefault();
  $("genError").textContent = "";
  try {
    const payload = buildPayload({
      guid: $("guid").value,
      merchantId: $("merchantId").value,
      merchantName: $("merchantName").value,
      alternateName: $("alternateName").value || undefined,
      merchantCity: $("merchantCity").value,
      mcc: $("mcc").value || undefined,
      amount: $("amount").value || undefined,
      billNumber: $("billNumber").value || undefined,
    });
    $("genPayload").textContent = payload;
    $("genOut").hidden = false;
    const wrap = $("qrWrap");
    wrap.replaceChildren();
    if (window.QRCode) {
      const canvas = document.createElement("canvas");
      canvas.id = "qrCanvas";
      wrap.append(canvas);
      window.QRCode.toCanvas(canvas, payload, { width: 520, margin: 2 }, (error) => {
        if (error) $("genError").textContent = "QR ছবি বানানো যায়নি, তবে payload ঠিক আছে।";
      });
    } else {
      wrap.textContent = "QR ছবির লাইব্রেরি লোড হয়নি (ইন্টারনেট লাগবে)। Payload নিচে আছে।";
    }
  } catch (error) {
    $("genOut").hidden = true;
    $("genError").textContent = error.messageBn ?? error.message;
  }
});

$("copyBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("genPayload").textContent);
  $("copyBtn").textContent = "কপি হয়েছে";
  setTimeout(() => ($("copyBtn").textContent = "Payload কপি করুন"), 1600);
});

$("downloadBtn").addEventListener("click", () => {
  const canvas = $("qrCanvas");
  if (!canvas) return;
  const link = document.createElement("a");
  link.download = "bangla-qr.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
});

$("parseForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const payload = $("payloadIn").value;
  const result = validatePayload(payload);
  const out = $("parseOut");
  out.replaceChildren();

  const status = document.createElement("p");
  status.className = result.valid ? "ok" : "err";
  status.textContent = result.valid
    ? "কোডটি ঠিক আছে। CRC মিলেছে।"
    : "কোডটিতে সমস্যা আছে, নিচে দেখুন।";
  out.append(status);

  const list = document.createElement("ul");
  list.className = "result";
  for (const error of result.errors) {
    const item = document.createElement("li");
    item.className = "err";
    item.textContent = error.messageBn;
    list.append(item);
  }
  for (const warning of result.warnings) {
    const item = document.createElement("li");
    item.textContent = warning.messageBn;
    list.append(item);
  }
  if (list.children.length) out.append(list);

  if (result.parsed) {
    const details = document.createElement("ul");
    details.className = "result";
    for (const line of describePayload(payload, "bn")) {
      const item = document.createElement("li");
      item.textContent = line;
      details.append(item);
    }
    out.append(details);
  }
});
