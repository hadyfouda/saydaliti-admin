// a throwaway test key, made on this runner: the build trusts it instead of the real public key
import crypto from "node:crypto";
import fs from "node:fs";
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
const der = privateKey.export({ type: "pkcs8", format: "der" });
const PASS = "shots-only-passphrase";
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.scryptSync(Buffer.from(PASS.normalize("NFC")), salt, 32, { N: 1024, r: 8, p: 1 });
const c = crypto.createCipheriv("aes-256-gcm", key, iv);
c.setAAD(Buffer.from(`saydaliti-signing-key|LIC|2|${spki}`));
const ct = Buffer.concat([c.update(der), c.final()]);
fs.writeFileSync("/tmp/LIC-k2.key.json", JSON.stringify({ v: 1, purpose: "LIC", kid: 2, spki, kdf: { name: "scrypt", N: 1024, r: 8, p: 1, salt: salt.toString("base64") }, cipher: "aes-256-gcm", iv: iv.toString("base64"), ct: ct.toString("base64"), tag: c.getAuthTag().toString("base64") }));
const f = "src/core/signing-keys.ts";
const s = fs.readFileSync(f, "utf8");
fs.writeFileSync(f, s.replace(/(LIC: SigningKey\[\] = \[\s*\{ kid: 2, spki: ")[^"]+/, `$1${spki}`));
