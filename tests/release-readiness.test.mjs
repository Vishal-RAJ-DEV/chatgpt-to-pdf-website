import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importPastedContent } from "../src/lib/import/pasted-content.ts";
import { preparePrintPayload } from "../src/lib/pdf/print-job.ts";
import { countExternalImages } from "../src/lib/pdf/external-media.ts";
import { parseConversationData } from "../src/lib/conversation/validation.ts";

const read = (path) => readFileSync(fileURLToPath(new URL("../"+path,import.meta.url)),"utf8");

const withMedia = () => importPastedContent(
 '<article data-role="assistant"><section style="border:1px solid #ddd">'
 + '<p>Private visual report</p>'
 + '<img src="https://example.net/private.png" alt="Chart" width="350" height="200">'
 + '<img src="data:image/png;base64,aGVsbG8=" alt="Embedded raster" width="120" height="80">'
 + '</section></article>',"html").conversation;

test("only the reverse proxy publishes ports and retrieval defaults to off",()=>{
 const compose=read("compose.yaml");
 const app=compose.split("  caddy:")[0];
 assert.doesNotMatch(app,/\bports:/);
 assert.ok(app.includes("${SHARED_LINK_SERVER_FETCH_ENABLED:-false}"));
 assert.match(compose,/condition: service_healthy/);
 assert.match(read("Caddyfile"),/reverse_proxy app:3000/);
 assert.match(read("Dockerfile"),/USER node/);
 assert.equal(JSON.parse(read("package.json")).scripts.build,"next build");
 assert.match(read("next.config.ts"),/no-store/);
});

test("preview keeps remote and embedded images together by default", () => {
  const { conversation } = preparePrintPayload(withMedia(), {});
  const layout = conversation.messages[0].blocks[0];
  assert.equal(layout.type, "layout");
  const images = layout.blocks.filter(block => block.type === "image");
  assert.deepEqual(images.map(image => image.alt), ["Chart", "Embedded raster"]);
  assert.equal(images[0].src, "https://example.net/private.png");
  assert.equal(images[0].sourceType, "remote");
  assert.match(images[1].src, /^data:image\/png;base64,/);
  assert.equal(parseConversationData(conversation).ok, true);
});

test("preview rejects invalid primary and fallback image sources", () => {
  for (const change of [{ src: "file:///local.png" }, { alternateSources: ["file:///local.png"] }]) {
    const conversation = withMedia();
    const image = conversation.messages[0].blocks[0].blocks.find(block => block.type === "image");
    Object.assign(image, change);
    assert.throws(() => preparePrintPayload(conversation, {}), /Invalid conversation/);
  }
});

test("nested image counts exclude embedded images and repeated previews preserve the input", () => {
  const conversation = withMedia();
  const original = structuredClone(conversation);
  assert.equal(countExternalImages(conversation), 1);
  const first = preparePrintPayload(conversation, {});
  assert.equal(countExternalImages(first.conversation), 1);
  assert.deepEqual(preparePrintPayload(first.conversation, first.preferences), first);
  assert.deepEqual(conversation, original);
});

test("privacy text, noindex and response protections remain visible for controlled testing",()=>{
 assert.match(read("src/app/layout.tsx"),/index: false/);
 assert.match(read("src/app/privacy/page.tsx"),/browser/);
 assert.match(read("src/components/site-footer.tsx"),/href="\/privacy"/);
 assert.match(read("src/components/pdf-export-controls.tsx"),/browser contacts image hosts/);
 assert.match(read("src/components/import-studio.tsx"),/2_000_000/);
 assert.match(read("src/components/shared-link-lab.tsx"),/8_000_000/);
 assert.match(read("docs/production.md"),/No deployment is performed/);
 assert.match(read(".gitignore"),/\.env\*/);
});
