export function certificateFileName(recipientName: string, serialNumber: string) {
  const safeName = recipientName.replace(/[<>:"/\\|?*\p{Cc}\s]+/gu, "_").replace(/^[._]+|[._]+$/g, "");
  const holder = Array.from(safeName).slice(0, 48).join("") || "certificate";
  const serial = serialNumber.replace(/[^a-z0-9-]/gi, "") || "document";
  return holder + "_" + serial + ".pdf";
}
