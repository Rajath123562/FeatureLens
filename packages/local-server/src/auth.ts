import crypto from "node:crypto";

export interface ServerTokens {
  sessionToken: string;
  collectorToken: string;
}

export function generateServerTokens(): ServerTokens {
  return {
    sessionToken: crypto.randomBytes(24).toString("hex"),
    collectorToken: crypto.randomBytes(24).toString("hex"),
  };
}

export function validateBearerToken(
  authHeader: string | undefined,
  expectedToken: string,
): boolean {
  if (!authHeader) return false;
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") {
    return false;
  }
  const token = parts[1];
  if (!token || token.length !== expectedToken.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expectedToken));
}
