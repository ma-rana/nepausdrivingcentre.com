import "server-only";
import QRCode from "qrcode";

export interface Setup { secret: string; uri: string; account: string; qr: { size: number; path: string } }

/** Drawn here on the server, as one line path: the secret goes to no other company, and no image file is made. */
export function withQr({ secret, uri, account }: { secret: string; uri: string; account: string }): Setup {
  const { size, data } = QRCode.create(uri, { errorCorrectionLevel: "M" }).modules;
  let path = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) path += `M${x} ${y}h1v1h-1z`;
  return { secret, uri, account, qr: { size, path } };
}
