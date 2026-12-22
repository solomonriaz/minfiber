# minfiber

[![tests](https://github.com/solomonriaz/minfiber/actions/workflows/tests.yml/badge.svg)](https://github.com/solomonriaz/minfiber/actions/workflows/tests.yml)

The ideas behind React in one file of JavaScript. You write functions that say what the page should look like. When something changes, only the affected ones are called again, and only the difference is applied to the page. Large updates can be done in small steps, so typing stays smooth. Lists are put into a new order with the fewest possible moves. To bring the last of 1,000 rows to the front, it moves 1 element, and the rule that React uses moves 999.

```js
import { createRoot, h, useState } from "./minfiber.js";

function Counter({ name }) {
  const [count, setCount] = useState(0);
  return h("button", { onclick: () => setCount((n) => n + 1) }, name, ": ", count);
}

createRoot(document.body).render([h(Counter, { name: "apples" }), h(Counter, { name: "pears" })]);
```

## Inspired by Meta

React comes from Facebook. [Its documentation](https://legacy.reactjs.org/docs/reconciliation.html) describes how it finds out what has changed on a page: two assumptions replace a comparison that would take far too long, and keys tell which row is which. I use React for my own website, and I wanted to understand what happens between a click and the new page.

This is an independent project. It is not affiliated with Meta and contains no code of React. For real pages, use React.

## How it works

**Snapshots.** Every render makes new notes about each thing on the page, called fibers, and never changes old ones. If nothing about a component can have changed, its old fiber is used again, with everything below it.

**Small steps.** The work is a list of small steps, and it can stop after each one. If a change can wait, the browser gets a chance to do something else every 5 ms. The page itself changes at the very end, all at once, so nobody ever sees half of an update.

**Two kinds of changes.** A change inside of `later(...)` can wait. If something urgent comes in between, the unfinished render is thrown away and done again afterwards. After five interruptions it is finished in one go, so that it cannot wait forever. The order still counts: if the state is 1, "add 10" can wait and "double it" is urgent, you see 2 first and 22 in the end, as if nobody had interrupted.

**Fewest moves.** When a list gets a new order, the longest row of elements that are already in the right order stays, and only the others move. Nobody can do it with fewer moves. React goes from left to right instead and moves everything that was in front of something it has already placed. I checked this in the source of React 19.2.8. It is simpler, and good enough for most lists.

There are `useState`, `useEffect`, `useMemo` and `useRef`.

## Results

From `results.json`, written by `npm run benchmark`, with Node 26.15.0. Moves on the page for a list of 1,000 rows, with both rules built into this program:

| New order | Fewest moves | Rule of React |
| --- | --- | --- |
| last row to the front | 1 | 999 |
| first row to the end | 1 | 1 |
| two rows change places | 2 | 997 |
| 10 rows go somewhere else | 10 | 446 |
| upside down | 999 | 999 |
| shuffled | 943 | 992 |

If one of 1,000 rows changes, one component is called, one thing on the page changes, and it takes 0.14 ms.

Now a list with 20,000 things changes while somebody types a letter every 20 ms:

| The list is | Longest wait for a letter | List is ready after |
| --- | --- | --- |
| urgent | 37 ms | 68 ms |
| allowed to wait | 16 ms | 142 ms |

Typing gets smoother, and the list takes twice as long, because parts of the work are done again.

All of this runs on a tiny page without a browser, which counts what is done to it. A real browser adds the time for drawing.

## Run it

There is nothing to install except Node 22 or newer.

```
git clone https://github.com/solomonriaz/minfiber
cd minfiber
npm test
npm run benchmark
```

To try it in a browser, run `python3 -m http.server` and open `http://localhost:8000/example.html`. It is a search field above 20,000 rows, with a switch that shows the difference.

The tests build 200 random pages and change each of them eight times. The result always has to be the same as a new page. 300 random mixtures of changes, new lists and interruptions have to end as if everything had been done in order.

## Limitations

- When the changes are applied at the end, that happens in one go. If thousands of elements are new, the page stands still for that moment.
- Only the parts of React listed above exist. There is no context, no error boundary and no rendering on a server.
- Input fields work with `value` and `checked`. Other special cases of the browser are not covered.

## License

MIT, for the code in this repository.
