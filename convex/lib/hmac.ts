const encoder = new TextEncoder();

const importKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

/** HMAC-SHA256 of the message, as lowercase hex. */
export async function sign(secret: string, message: string) {
  const signature = await crypto.subtle.sign("HMAC", await importKey(secret), encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** crypto.subtle.verify compares in constant time, unlike `===` on two strings. */
export async function verify(secret: string, message: string, signature: string) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16));
  return await crypto.subtle.verify("HMAC", await importKey(secret), bytes, encoder.encode(message));
}
