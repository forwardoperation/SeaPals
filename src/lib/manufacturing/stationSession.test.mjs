import { test } from "node:test";
import assert from "node:assert/strict";
import { OFFLINE_PREVIEW_ORIGIN, OFFLINE_PREVIEW_TOKEN, PREVIEW_EXIT_KEY, STAFF_TOKEN_KEY, initialStationSession } from "./stationSession.mjs";

test("a new or stale preview tab opens the fixture without reading a saved staff token", () => {
  for (const origin of [OFFLINE_PREVIEW_ORIGIN, "http://localhost:3128"]) {
    for (const closed of [null, "1"]) {
      const session = initialStationSession(origin, key => {
        assert.equal(key, PREVIEW_EXIT_KEY);
        return closed;
      });
      assert.deepEqual(session, { offline: true, credential: closed ? "" : OFFLINE_PREVIEW_TOKEN });
    }
  }
});

test("ordinary station origins use staff sign-in regardless of the preview exit flag", () => {
  for (const origin of ["http://127.0.0.1:3127", "http://localhost:3000", "https://searealm.com", "https://preview.example:3128"]) {
    for (const saved of [null, "saved-staff-credential"]) {
      const session = initialStationSession(origin, key => {
        assert.equal(key, STAFF_TOKEN_KEY);
        return saved;
      });
      assert.deepEqual(session, { offline: false, credential: saved ?? "" });
    }
  }
});
