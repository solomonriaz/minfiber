/**
 * The ideas behind React in one file.
 *
 * Components are functions that say what the page should look like. When something changes, they are
 * called again, and the difference to the last time is applied to the page. Finding the difference
 * can take long. So it is done in small steps, and the page only changes when all of them are done.
 * In between, something more important can come first.
 */

export const Fragment = Symbol("fragment");
const TEXT = Symbol("text");
const URGENT = 1;
const LATER = 2;
const PATIENCE = 5; // after so many interruptions, a render is finished in one go

let calling = null; // the component that is being called right now
let relaxed = false; // are we inside of later()?

/** Describes a thing, for example h("button", { onclick: go }, "Go"). Nothing is made yet. */
export function h(type, props, ...children) {
  const { key = null, ...rest } = props ?? {};
  if (children.length) rest.children = children.length === 1 ? children[0] : children;
  return { type, key, props: rest };
}

/** Every child gets a name that is unique within its parent: its key, or else its position. */
function named(children) {
  const found = new Map();
  (Array.isArray(children) ? children : [children]).forEach((child, i) => {
    if (child === null || child === undefined || typeof child === "boolean") return;
    let element = child;
    if (Array.isArray(child)) element = { type: Fragment, key: null, props: { children: child } };
    else if (typeof child !== "object") element = { type: TEXT, key: null, props: { text: String(child) } };
    const name = element.key === null ? i : `key ${element.key}`;
    if (found.has(name)) throw new Error(`two children have the key ${element.key}`);
    found.set(name, element);
  });
  return [...found];
}

/** A place lives as long as its thing is on the page. A fiber is what is there after one render, and
 * is never changed later. A render that is thrown away leaves no traces, because all it has done is
 * to make new fibers. */
function newPlace(up, root) {
  return { up, root, dom: null, shown: [], listener: null, cells: [], own: 0, below: 0, gone: false };
}

/** One attempt to find out what the page should look like. */
class Render {
  constructor(root, lanes) {
    this.root = root;
    this.lanes = lanes; // which updates are taken into account
    this.made = []; // new fibers, children before their parents
    this.stack = [];
    this.open(null, root.fiber, root.fiber, null);
  }

  /** Begins with a thing. If nothing about it can have changed, the old fiber is used again, with
   * everything that is in it. */
  open(name, element, old, up) {
    const { type, props } = element;
    const place = old ? old.place : newPlace(up.place, this.root);
    const same = old && (old.props === props || (type === TEXT && old.props.text === props.text));
    if (same && !((place.own | place.below) & this.lanes)) {
      up.kids.set(name, old);
      return;
    }
    const fiber = { type, props, place, old, output: props.children, kids: new Map(), gone: [], notes: [], effects: [] };
    if (typeof type === "function") {
      fiber.output = same && !(place.own & this.lanes) ? old.output : this.call(fiber);
    }
    this.stack.push({ name, fiber, todo: named(fiber.output), next: 0 });
  }

  /** The smallest amount of work: one thing. Returns false when there is nothing left to do. */
  step() {
    const { name, fiber, todo, next } = this.stack.at(-1);
    if (next < todo.length) {
      this.stack.at(-1).next++;
      const [kid, element] = todo[next];
      const old = fiber.old?.kids.get(kid);
      this.open(kid, element, old?.type === element.type ? old : undefined, fiber);
      return true;
    }
    this.close(fiber);
    this.stack.pop();
    this.stack.at(-1)?.fiber.kids.set(name, fiber);
    return this.stack.length > 0;
  }

  /** All children are done. New elements are made here, as nobody can see them yet. */
  close(fiber) {
    const { type, props, place, old } = fiber;
    const { ownerDocument } = this.root.place.dom;
    for (const [name, kid] of old?.kids ?? []) {
      if (fiber.kids.get(name)?.place !== kid.place) fiber.gone.push(kid);
    }
    if (!old && type === TEXT) place.dom = ownerDocument.createTextNode(props.text);
    if (!old && typeof type === "string") {
      place.dom = ownerDocument.createElement(type);
      setProps(place, {}, props);
      arrange(place, nodes(fiber), fewestMoves);
    }
    this.made.push(fiber);
  }

  call(fiber) {
    calling = { fiber, lanes: this.lanes, next: 0 };
    try {
      const output = fiber.type(fiber.props);
      if (calling.next !== fiber.place.cells.length) throw new Error("a component has to call the same hooks every time");
      return output;
    } finally {
      calling = null;
    }
  }
}

/** The page elements right below a fiber. Components have none of their own. */
function nodes(fiber, found = []) {
  for (const kid of fiber.kids.values()) {
    if (kid.place.dom) found.push(kid.place.dom);
    else nodes(kid, found);
  }
  return found;
}

function setProps(place, before, after) {
  const { dom } = place;
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = after[name];
    if (name === "children" || Object.is(value, before[name])) continue;
    if (name.startsWith("on")) {
      // One listener stays on the element and looks up what to do. A new function costs nothing.
      const event = name.slice(2).toLowerCase();
      place.listener ??= { does: {}, handleEvent: (e) => place.listener.does[e.type]?.(e) };
      if (!(event in place.listener.does)) dom.addEventListener(event, place.listener);
      place.listener.does[event] = value;
    } else if (name === "value" || name === "checked") dom[name] = value ?? "";
    else if (value === null || value === undefined || value === false) dom.removeAttribute(name === "className" ? "class" : name);
    else dom.setAttribute(name === "className" ? "class" : name, value === true ? "" : value);
  }
}

/** Brings the children of an element into the right order. */
function arrange(place, wanted, rule) {
  const { dom, shown } = place;
  if (shown.length === wanted.length && shown.every((node, i) => node === wanted[i])) return;
  const keep = new Set(wanted);
  for (const node of shown) if (!keep.has(node)) dom.removeChild(node);
  const before = new Map(shown.map((node, i) => [node, i]));
  const stay = rule(wanted.map((node) => before.get(node) ?? -1));
  let next = null;
  for (let i = wanted.length - 1; i >= 0; i--) {
    if (!stay.has(i)) dom.insertBefore(wanted[i], next);
    next = wanted[i];
  }
  place.shown = wanted;
}

/** Gets the old position of everything in the new order (-1 for new things). Returns what does not
 * have to move: the longest row in which the old positions go up (patience sorting). */
export function fewestMoves(before) {
  const ends = []; // ends[n]: where the best row of n + 1 things ends
  const previous = [];
  before.forEach((position, i) => {
    if (position < 0) return;
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (before[ends[middle]] < position) low = middle + 1;
      else high = middle;
    }
    previous[i] = ends[low - 1];
    ends[low] = i;
  });
  const stay = new Set();
  for (let i = ends.at(-1); i !== undefined; i = previous[i]) stay.add(i);
  return stay;
}

/** The rule that React uses, for comparison. It goes from left to right, and whatever was in front of
 * something that is already placed has to move. */
export function movesLikeReact(before) {
  let last = -1;
  const stay = new Set();
  before.forEach((position, i) => {
    if (position <= last) return;
    last = position;
    stay.add(i);
  });
  return stay;
}

class Root {
  /** With `manual`, nothing happens by itself, and you call `work` or `flush`. */
  constructor(container, { manual = false, rule = fewestMoves } = {}) {
    Object.assign(this, { manual, rule, current: null, interrupted: 0, timer: null, soon: false });
    this.place = Object.assign(newPlace(null, this), { dom: container, below: URGENT });
    const Page = () => {
      const [element, show] = useState(null);
      this.render = show;
      return element;
    };
    this.fiber = { type: "page", props: { children: h(Page) }, place: this.place, kids: new Map() };
    this.work();
  }

  /** Something has changed, so a render that is going on is based on old facts. */
  ask() {
    if (this.current) this.interrupted++;
    this.current = null;
    if (this.manual) return;
    if (this.place.below & URGENT && !this.soon) {
      this.soon = true;
      queueMicrotask(() => {
        this.soon = false;
        this.work(Infinity, URGENT);
      });
    }
    this.timer ??= setTimeout(() => this.slice());
  }

  /** A few milliseconds of work, then the browser gets a chance to do something else. */
  slice() {
    this.timer = null;
    const end = performance.now() + 5;
    while (this.work(20) && performance.now() < end);
    if (this.place.below) this.timer = setTimeout(() => this.slice());
  }

  /** Does up to `units` steps and returns whether something is left to do. If a component fails, the
   * page stays as it is, and whoever called this gets the error. */
  work(units = Infinity, lanes = URGENT | LATER) {
    while (units > 0 && this.place.below & lanes) {
      this.current ??= new Render(this, this.place.below & URGENT ? URGENT : URGENT | LATER);
      const render = this.current;
      const inOneGo = render.lanes & LATER && this.interrupted >= PATIENCE;
      this.current = null; // in case of an error
      while (render.step()) {
        if (--units <= 0 && !inOneGo) {
          this.current = render;
          return true;
        }
      }
      units--;
      if (render.lanes & LATER) this.interrupted = 0;
      this.commit(render);
    }
    return this.place.below > 0;
  }

  flush() {
    while (this.work());
  }

  unmount() {
    this.render(null);
    this.flush();
  }

  /** Now the page changes, all at once. */
  commit(render) {
    const undo = [];
    const effects = [];
    for (const fiber of render.made) {
      const { type, props, place, old } = fiber;
      for (const kid of fiber.gone) leave(kid, undo);
      for (const note of fiber.notes) note();
      if (old && type === TEXT) place.dom.data = props.text;
      else if (old && place.dom) {
        setProps(place, old.props, props);
        arrange(place, nodes(fiber), this.rule);
      }
      place.own &= ~render.lanes;
      place.below = 0;
      for (const kid of fiber.kids.values()) place.below |= kid.place.own | kid.place.below;
      effects.push(...fiber.effects);
      fiber.old = fiber.gone = fiber.notes = fiber.effects = null;
    }
    this.fiber = render.made.at(-1);
    for (const { cell } of effects) if (cell.undo) undo.push(cell.undo);
    for (const action of undo) action();
    for (const { cell, effect, needs } of effects) {
      cell.undo = effect() ?? null;
      cell.needs = needs ?? null;
    }
  }
}

/** A thing disappears, with everything in it. */
function leave(fiber, undo) {
  fiber.place.gone = true;
  for (const cell of fiber.place.cells) if (cell.undo) undo.push(cell.undo);
  for (const kid of fiber.kids.values()) leave(kid, undo);
}

export function createRoot(container, options) {
  return new Root(container, options);
}

/** Changes that are made inside of `action` can wait. Everything else goes first. */
export function later(action) {
  const before = relaxed;
  relaxed = true;
  try {
    action();
  } finally {
    relaxed = before;
  }
}

function hook(make) {
  if (!calling) throw new Error("hooks only work while a component is being called");
  const { fiber } = calling;
  const { cells } = fiber.place;
  const i = calling.next++;
  if (i === cells.length) {
    if (fiber.old) throw new Error("a component has to call the same hooks every time");
    cells.push(make(fiber.place));
  }
  return cells[i];
}

function update(place, cell, action) {
  if (calling) throw new Error("state cannot be changed while a component is being called");
  if (place.gone) return;
  const lane = relaxed ? LATER : URGENT;
  cell.queue.push({ action, lane });
  place.own |= lane;
  for (let up = place.up; up; up = up.up) up.below |= lane;
  place.root.ask();
}

/** Changes that can wait are skipped by an urgent render. So that they still count in the right order,
 * everything after a skipped change is done again when its turn comes. */
export function useState(first) {
  const cell = hook((place) => {
    const made = { base: typeof first === "function" ? first() : first, queue: [] };
    made.set = (action) => update(place, made, action);
    return made;
  });
  let { base } = cell;
  let state = base;
  const kept = [];
  for (const { action, lane } of cell.queue) {
    if (!(lane & calling.lanes)) {
      kept.push({ action, lane });
      continue;
    }
    state = typeof action === "function" ? action(state) : action;
    if (kept.length) kept.push({ action, lane: URGENT });
    else base = state;
  }
  calling.fiber.notes.push(() => Object.assign(cell, { base, queue: kept }));
  return [state, cell.set];
}

const same = (a, b) => Boolean(a && b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/** Runs `effect` after the page has changed, if something in `needs` is different from last time.
 * What it returns is called before the next time, and at the end. */
export function useEffect(effect, needs) {
  const cell = hook(() => ({ undo: null, needs: null }));
  if (!same(cell.needs, needs)) calling.fiber.effects.push({ cell, effect, needs });
}

export function useMemo(make, needs) {
  const cell = hook(() => ({ value: undefined, needs: null }));
  const value = same(cell.needs, needs) ? cell.value : make();
  calling.fiber.notes.push(() => Object.assign(cell, { value, needs }));
  return value;
}

export function useRef(first) {
  return useMemo(() => ({ current: first }), []);
}
