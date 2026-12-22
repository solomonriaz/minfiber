/** How many moves a new order takes, how much is called again, and how long the page is blocked.
 * Writes results.json. */
import { writeFileSync } from "node:fs";
import { createRoot, fewestMoves, h, later, movesLikeReact, useState } from "./minfiber.js";
import { Page } from "./tinypage.js";

const N = 1000;
const keys = Array.from({ length: N }, (_, i) => i);
let state = 7;
const random = () => (state = (state * 48271) % 2147483647) / 2147483647;

function shuffled() {
  const list = [...keys];
  for (let i = N - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const rows = (order) => h("ul", null, order.map((key) => h("li", { key }, key)));

function moves(order, rule) {
  const page = new Page();
  const root = createRoot(page.body, { manual: true, rule });
  root.render(rows(keys));
  root.flush();
  root.render(rows(order));
  root.flush();
  return page.count.moved;
}

const orders = {
  "last row to the front": [N - 1, ...keys.slice(0, -1)],
  "first row to the end": [...keys.slice(1), 0],
  "two rows change places": keys.with(1, N - 2).with(N - 2, 1),
  "10 rows go somewhere else": keys.filter((k) => k % 100 !== 50).toSpliced(500, 0, ...keys.filter((k) => k % 100 === 50)),
  "upside down": keys.toReversed(),
  "shuffled": shuffled(),
};
const table = Object.entries(orders).map(([name, order]) => ({
  order: name,
  fewest: moves(order, fewestMoves),
  react: moves(order, movesLikeReact),
}));

/** One of 1,000 rows changes. */
let calls = 0;
const set = {};
const Row = ({ id }) => {
  const [text, setText] = useState("");
  set[id] = setText;
  calls++;
  return h("li", null, id, text);
};
const page = new Page();
const root = createRoot(page.body, { manual: true });
root.render(h("ul", null, keys.map((id) => h(Row, { key: id, id }))));
root.flush();
calls = page.count.changed = 0;
set[500]("!");
const oneRow = [];
root.flush();
const oneCall = { components_called: calls, page_changes: page.count.changed };
for (let i = 0; i < 200; i++) {
  set[i](`${i}!`);
  const begin = performance.now();
  root.flush();
  oneRow.push(performance.now() - begin);
}

/** A list of 20,000 things is rendered while somebody types a letter every 20 ms. */
async function typing(patient) {
  const page = new Page();
  const root = createRoot(page.body);
  let type;
  let show;
  const Field = () => {
    const [text, setText] = useState("");
    type = setText;
    return h("b", null, text);
  };
  const List = () => {
    const [mark, setMark] = useState("a");
    show = setMark;
    return Array.from({ length: 20_000 }, (_, i) => h("i", null, mark, i));
  };
  root.render([h(Field), h(List)]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const waits = [];
  let listAfter = 0;
  const begin = performance.now();
  if (patient) later(() => show("b"));
  else show("b");
  for (let i = 1; i <= 10; i++) {
    const due = begin + 20 * i;
    await new Promise((resolve) => setTimeout(resolve, Math.max(due - performance.now(), 0)));
    type((text) => `${text}x`);
    await null;
    waits.push(performance.now() - due);
    if (!listAfter && page.body.inner.includes("<i>b0</i>")) listAfter = performance.now() - begin;
  }
  while (!listAfter) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (page.body.inner.includes("<i>b0</i>")) listAfter = performance.now() - begin;
  }
  return { longest_wait: Math.max(...waits), list_after: listAfter };
}

const waits = { urgent: [], later: [] };
await typing(true); // warm up
for (let i = 0; i < 7; i++) {
  waits.urgent.push(await typing(false));
  waits.later.push(await typing(true));
}
const summary = Object.fromEntries(
  Object.entries(waits).map(([name, runs]) => [
    name,
    {
      longest_wait_ms: +median(runs.map((r) => r.longest_wait)).toFixed(1),
      list_after_ms: +median(runs.map((r) => r.list_after)).toFixed(0),
    },
  ]),
);
const results = {
  node: process.version,
  rows: N,
  moves: table,
  one_row_changes: { ...oneCall, ms: +median(oneRow).toFixed(3) },
  typing_during_20000_things: summary,
};
console.log(JSON.stringify(results, null, 1));
writeFileSync("results.json", `${JSON.stringify(results, null, 2)}\n`);
