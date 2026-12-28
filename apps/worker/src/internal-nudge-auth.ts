import { createHash, createHmac } from "node:crypto";

export const internalNudgePath = "/v1/internal/nudges/run";
const internalNudgePurpose = "ryanos:internal-nudges:v1";

export function signInternalNudgeRequest(masterKey: Buffer, body: string): {
  timestamp: string;
  signature: string;
} {
  const timestamp = String(Date.now());
  const derivedKey = createHmac("sha256", masterKey).update(internalNudgePurpose).digest();
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const value = `${timestamp}\nPOST\n${internalNudgePath}\n${bodyHash}`;
  return {
    timestamp,
    signature: createHmac("sha256", derivedKey).update(value).digest("hex")
  };
}
