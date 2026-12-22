import assert from "node:assert/strict";
import { test } from "node:test";
import { Fragment, createRoot, fewestMoves, h, later, movesLikeReact, useEffect, useMemo, useRef, useState } from "./minfiber.js";
import { Page } from "./tinypage.js";

/** Numbers that look random and are the same every time. */
function dice(seed) {
  let state = seed + 1;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  next();
  return { next, below: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] };
}

function shuffled(list, rng) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = rng.below(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function start(element, options) {
  const page = new Page();
  const root = createRoot(page.body, { manual: true, ...options });
  if (element !== undefined) root.render(element);
  root.flush();
  return { page, root, body: page.body };
}

test("all kinds of things", () => {
  const Name = ({ first, children }) => [first, " ", children];
  const { body } = start(
    h("p", { id: "x", className: "big", hidden: true, title: null, lang: undefined }, "1 < 2", false, null, 0, [h("b"), h(Fragment, null, "a", "b")], h(Name, { first: "Ada" }, h("i", null, "L."))),
  );
  assert.equal(body.inner, '<p class="big" hidden="" id="x">1 &#60; 20<b></b>abAda <i>L.</i></p>');
});

test("a changed page is the same as a new one", () => {
  const Box = ({ tag, children }) => h(tag, null, children);
  for (let seed = 0; seed < 200; seed++) {
    const rng = dice(seed);
    const tree = (depth) => {
      const kind = rng.next();
      if (depth === 0 || kind < 0.2) return rng.pick(["a", "b", 7, null, false, ""]);
      const count = rng.below(5);
      const keys = shuffled([1, 2, 3, 4, 5, 6], rng);
      const children = Array.from({ length: count }, (_, i) => {
        const child = tree(depth - 1);
        return child?.type && rng.next() < 0.7 ? { ...child, key: keys[i] } : child;
      });
      if (kind < 0.3) return children;
      if (kind < 0.45) return h(Box, { tag: rng.pick(["p", "q"]) }, ...children);
      if (kind < 0.55) return h(Fragment, null, ...children);
      return h(rng.pick(["p", "q"]), { id: rng.pick([undefined, "x", "y"]), lang: rng.pick([null, "en"]) }, ...children);
    };
    const changed = start(undefined, { rule: rng.pick([fewestMoves, movesLikeReact]) });
    for (let round = 0; round < 8; round++) {
      const element = tree(4);
      changed.root.render(element);
      changed.root.flush();
      assert.equal(changed.body.inner, start(element).body.inner, `seed ${seed}, round ${round}`);
    }
  }
});

test("with keys, every element is kept and only moves", () => {
  const rng = dice(1);
  const list = (keys) => h("ul", null, keys.map((key) => h("li", { key, id: key }, key)));
  const { page, root, body } = start(list([]));
  let before = new Map();
  for (let round = 0; round < 200; round++) {
    const keys = shuffled(Array.from({ length: 12 }, (_, i) => i), rng).slice(0, rng.below(13));
    page.count.created = 0;
    root.render(list(keys));
    root.flush();
    const now = new Map(body.childNodes[0].childNodes.map((node) => [node.attributes.get("id"), node]));
    assert.deepEqual([...now.keys()], keys);
    for (const [key, node] of now) if (before.has(key)) assert.equal(node, before.get(key));
    assert.equal(page.count.created, 2 * keys.filter((key) => !before.has(key)).length);
    before = now;
  }
});

/** The true minimum: tries all moves, then all pairs of moves, and so on. */
function searchMoves(order) {
  const goal = order.map((_, i) => i).join();
  let layer = new Set([order.join()]);
  for (let moves = 0; ; moves++) {
    if (layer.has(goal)) return moves;
    const following = new Set();
    for (const text of layer) {
      const list = text.split(",");
      list.forEach((item, i) => {
        const rest = list.toSpliced(i, 1);
        for (let j = 0; j <= rest.length; j++) following.add(rest.toSpliced(j, 0, item).join());
      });
    }
    layer = following;
  }
}

test("nobody can do it with fewer moves", () => {
  const orders = (list) => (list.length ? list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map((rest) => [x, ...rest])) : [[]]);
  for (const order of orders([0, 1, 2, 3, 4])) {
    assert.equal(order.length - fewestMoves(order).size, searchMoves(order), order.join());
    assert.ok(movesLikeReact(order).size <= fewestMoves(order).size);
  }
});

test("moves on the page", () => {
  const list = (keys) => keys.map((key) => h("li", { key }));
  const keys = Array.from({ length: 100 }, (_, i) => i);
  const lastFirst = [99, ...keys.slice(0, 99)];
  const swapped = keys.with(1, 98).with(98, 1);
  const count = (order, rule) => {
    const { page, root } = start(list(keys), { rule });
    root.render(list(order));
    root.flush();
    return page.count.moved;
  };
  assert.deepEqual([count(lastFirst, fewestMoves), count(lastFirst, movesLikeReact)], [1, 99]);
  assert.deepEqual([count(swapped, fewestMoves), count(swapped, movesLikeReact)], [2, 97]);
  assert.deepEqual([count(keys, fewestMoves), count(keys, movesLikeReact)], [0, 0]);
});

function Counter({ name }) {
  const [count, setCount] = useState(0);
  return h("button", { onclick: () => setCount((n) => n + 1) }, name, count);
}

test("state follows the key", () => {
  const list = (names) => names.map((name) => h(Counter, { key: name, name }));
  const { root, body } = start(list(["a", "b", "c"]));
  body.childNodes[1].fire("click");
  body.childNodes[1].fire("click");
  root.flush();
  assert.equal(body.inner, "<button>a0</button><button>b2</button><button>c0</button>");
  root.render(list(["c", "b"]));
  root.flush();
  assert.equal(body.inner, "<button>c0</button><button>b2</button>");
  root.render(list(["a", "b"]));
  root.flush();
  assert.equal(body.inner, "<button>a0</button><button>b2</button>", "a was gone and starts again");
});

test("only what has changed is called again", () => {
  const calls = [];
  const set = {};
  const Row = ({ id }) => {
    const [text, setText] = useState("");
    set[id] = setText;
    calls.push(id);
    return h("li", null, id, text);
  };
  const App = () => h("ul", null, [1, 2, 3, 4].map((id) => h(Row, { key: id, id })));
  const { page, root, body } = start(h(App));
  calls.length = page.count.changed = 0;
  set[3]("!");
  set[3]((text) => `${text}?`);
  root.flush();
  assert.deepEqual(calls, [3], "two changes, one call");
  assert.equal(body.inner, "<ul><li>1</li><li>2</li><li>3!?</li><li>4</li></ul>");
  assert.equal(page.count.changed, 1);
});

test("effects run after the page has changed, and are undone", () => {
  const log = [];
  const Part = ({ name, value, children }) => {
    useEffect(() => {
      log.push(`+${name}${value} on ${page.body.childNodes.length}`);
      return () => log.push(`-${name}${value}`);
    }, [value]);
    useEffect(() => void log.push(`${name} always`));
    return children ?? h("i");
  };
  const page = new Page();
  const root = createRoot(page.body, { manual: true });
  const show = (outer, inner) => {
    root.render(h(Part, { name: "a", value: outer }, h(Part, { name: "b", value: inner })));
    root.flush();
    return log.splice(0);
  };
  assert.deepEqual(show(1, 1), ["+b1 on 1", "b always", "+a1 on 1", "a always"]);
  assert.deepEqual(show(1, 2), ["-b1", "+b2 on 1", "b always", "a always"]);
  root.unmount();
  assert.deepEqual(log, ["-a1", "-b2"]);
});

test("memo and ref", () => {
  let made = 0;
  let turn;
  const App = ({ n }) => {
    const [, set] = useState(0);
    const calls = useRef(0);
    turn = () => set((x) => x + 1);
    calls.current++;
    const square = useMemo(() => ++made && n * n, [n]);
    return `${square} ${calls.current}`;
  };
  const { root, body } = start(h(App, { n: 3 }));
  turn();
  root.flush();
  assert.equal(body.inner, "9 2");
  root.render(h(App, { n: 4 }));
  root.flush();
  assert.deepEqual([body.inner, made], ["16 3", 2]);
});

test("mistakes are reported and leave the page alone", () => {
  const Odd = ({ more }) => {
    if (more) useState(0);
    return "fine";
  };
  const Fails = () => {
    throw new Error("no");
  };
  const Changes = () => {
    const [, set] = useState(0);
    set(1);
  };
  const { root, body } = start(h(Odd, { more: false }));
  for (const [element, message] of [
    [h(Odd, { more: true }), /same hooks/],
    [["new", h(Fails)], /no/],
    [h(Changes), /while a component/],
    [[h("b", { key: 1 }), h("i", { key: 1 })], /key 1/],
  ]) {
    root.render(element);
    assert.throws(() => root.flush(), message);
    assert.equal(body.inner, "fine");
  }
  root.render("good");
  root.flush();
  assert.equal(body.inner, "good");
  assert.throws(() => useState(0), /while a component/);
});

test("the page changes all at once", () => {
  const list = (mark) => Array.from({ length: 50 }, (_, i) => h("i", null, mark, i));
  const { root, body } = start(list("a"));
  const [before, after] = [body.inner, start(list("b")).body.inner];
  root.render(list("b"));
  let steps = 0;
  while (root.work(1)) {
    assert.equal(body.inner, before);
    steps++;
  }
  assert.ok(steps > 100);
  assert.equal(body.inner, after);
});

test("urgent changes go first, and the order still counts", () => {
  let set;
  const App = () => {
    const [n, change] = useState(1);
    set = change;
    return n;
  };
  const { root, body } = start([h(App), Array.from({ length: 20 }, () => h("i"))]);
  later(() => set((n) => n + 10));
  root.work(3);
  set((n) => n * 2);
  assert.ok(body.inner.startsWith("1"));
  root.work(Infinity, 1);
  assert.ok(body.inner.startsWith("2"), "1 * 2, the addition is still waiting");
  root.flush();
  assert.ok(body.inner.startsWith("22"), "(1 + 10) * 2, as if nobody had interrupted");
});

test("whatever the timing, the result is the same", () => {
  for (let seed = 0; seed < 300; seed++) {
    const rng = dice(seed);
    const names = ["a", "b", "c", "d", "e"];
    const set = {};
    const Cell = ({ name, shared }) => {
      const [n, change] = useState(1);
      set[name] = change;
      return h("i", null, name, n, "/", shared);
    };
    const list = (order, shared) => h("p", null, order.map((name) => h(Cell, { key: name, name, shared })));
    const { root, body } = start(list(names, 0));
    const expected = Object.fromEntries(names.map((name) => [name, 1]));
    let order = names;
    let shared = 0;
    for (let turn = 0; turn < 40; turn++) {
      const run = rng.next() < 0.5 ? later : (action) => action();
      const kind = rng.next();
      if (kind < 0.4) {
        const name = rng.pick(names);
        const change = rng.pick([(n) => n + 1, (n) => (n * 3) % 1000, () => 5]);
        run(() => set[name](change));
        expected[name] = change(expected[name]);
      } else if (kind < 0.55) {
        order = shuffled(names, rng);
        shared++;
        const element = list(order, shared);
        run(() => root.render(element));
      } else root.work(rng.below(25));
      const seen = new Set([...body.inner.matchAll(/\/(\d+)/g)].map((match) => match[1]));
      assert.equal(seen.size, 1, "all cells must come from the same render");
    }
    root.flush();
    assert.equal(body.inner, `<p>${order.map((name) => `<i>${name}${expected[name]}/${shared}</i>`).join("")}</p>`, `seed ${seed}`);
  }
});

test("work that can wait is done in the end, even if there is always something urgent", () => {
  let type;
  const App = () => {
    const [text, setText] = useState("");
    type = setText;
    return text;
  };
  const { root, body } = start([h(App), "old"]);
  later(() => root.render([h(App), Array.from({ length: 100 }, () => h("i")), "new"]));
  let turns = 0;
  while (!body.inner.endsWith("new")) {
    type((text) => `${text}x`);
    root.work(10);
    assert.ok(++turns < 50);
  }
});

test("a component that is gone cannot be changed any more", () => {
  let set;
  const App = () => {
    const [n, change] = useState(1);
    set = change;
    return n;
  };
  const { root, body } = start(h(App));
  root.render("other");
  root.flush();
  set(2);
  assert.equal(root.work(), false);
  assert.equal(body.inner, "other");
});

test("without manual, everything happens by itself", async () => {
  const page = new Page();
  const root = createRoot(page.body);
  root.render(h(Counter, { name: "n" }));
  await null;
  assert.equal(page.body.inner, "<button>n0</button>");
  page.body.childNodes[0].fire("click");
  page.body.childNodes[0].fire("click");
  await null;
  assert.equal(page.body.inner, "<button>n2</button>");
  later(() => root.render("slow"));
  await null;
  assert.equal(page.body.inner, "<button>n2</button>");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(page.body.inner, "slow");
});
