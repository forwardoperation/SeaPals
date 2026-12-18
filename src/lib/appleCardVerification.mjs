import { SignedDataVerifier } from "@apple/app-store-server-library";
import root from "./appleRootG3.mjs";
import { BUNDLE_ID } from "./playerCardStore.mjs";

export function cardVerifier({ environment, appId }) {
  return new SignedDataVerifier([Buffer.from(root, "base64")], true, environment, BUNDLE_ID, appId);
}

export async function readAppleBody(request) {
  const max = 65536;
  if (Number(request.headers.get("content-length")) > max || !request.body) return null;
  const reader = request.body.getReader();
  let length = 0;
  const blocks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((length += value.byteLength) > max) { await reader.cancel(); return null; }
      blocks.push(value);
    }
    return JSON.parse(Buffer.concat(blocks).toString("utf8"));
  } catch { return null; }
  finally { reader.releaseLock(); }
}
