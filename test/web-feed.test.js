import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");

test("live feed shows a Timestamp column", () => {
  assert.match(html, /<span>Transaction Hash<\/span><span>Timestamp<\/span><span>Signal<\/span><span>Method<\/span>/);
  assert.match(html, /className="txtime"/);
});

test("timestamps come from block timestamp RPC, formatted local", () => {
  assert.match(html, /collect\(blk\.transactions,parseInt\(blk\.timestamp/);
  assert.match(html, /\["eth_getBlockByNumber",\[hex\(n\),false\]\]/);
  assert.match(html, /Intl\.DateTimeFormat\(undefined/);
  assert.match(html, /tm\.dateTime=new Date\(r\.ts\*1000\)\.toISOString\(\)/);
});

test("pagination is terminal style with prev/next", () => {
  assert.match(html, /#tx-pager::before\{content:"\$ page"/);
  assert.match(html, /pg nav/);
  assert.match(html, /aria-label","Previous page"/);
  assert.match(html, /aria-label","Next page"/);
});
