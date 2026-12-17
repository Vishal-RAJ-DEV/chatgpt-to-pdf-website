import assert from "node:assert/strict";
import test from "node:test";
import { richFixture } from "./browser/fixtures.mjs";
import { importExtensionDocument } from "../src/lib/import/extension-document.ts";

test("extension import matches panel colors and legacy assistant filtering", () => {
  const doc = { schemaVersion: 1, conversation: richFixture(), preferences: { excludeUserMessages: true } };
  const panel = doc.conversation.messages[1].blocks.find(b => b.type === "layout");
  panel.sourceBorder = "rgb(1, 2, 3)";
  const result = importExtensionDocument(JSON.stringify(doc));
  const imported = result.conversation.messages[1].blocks.find(b => b.type === "layout");
  assert.equal(imported.sourceBackground, undefined);
  assert.equal(imported.sourceBorder, panel.sourceBorder);
  assert.equal(result.preferences.messageFilter, "assistant");
  assert.equal(result.preferences.excludeUserMessages, false);
});
