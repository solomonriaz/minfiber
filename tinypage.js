/** Just enough of a browser page to run without a browser. It counts everything that is done to it. */
export class Page {
  constructor() {
    this.count = { created: 0, placed: 0, moved: 0, removed: 0, changed: 0 };
    this.body = new Element(this, "body");
  }

  createElement(name) {
    this.count.created++;
    return new Element(this, name);
  }

  createTextNode(data) {
    this.count.created++;
    return new Text(this, data);
  }
}

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

class Text {
  #data;
  parentNode = null;

  constructor(ownerDocument, data) {
    this.ownerDocument = ownerDocument;
    this.#data = data;
  }

  set data(value) {
    this.ownerDocument.count.changed++;
    this.#data = value;
  }

  get html() {
    return escape(this.#data);
  }
}

class Element {
  parentNode = null;
  childNodes = [];
  attributes = new Map();
  listeners = new Map();

  constructor(ownerDocument, name) {
    this.ownerDocument = ownerDocument;
    this.name = name;
  }

  insertBefore(node, next) {
    this.ownerDocument.count[node.parentNode ? "moved" : "placed"]++;
    if (node.parentNode) node.parentNode.childNodes.splice(node.parentNode.childNodes.indexOf(node), 1);
    const at = next ? this.childNodes.indexOf(next) : this.childNodes.length;
    if (at < 0) throw new Error("the next node is not in here");
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
  }

  removeChild(node) {
    if (node.parentNode !== this) throw new Error("this node is not in here");
    this.ownerDocument.count.removed++;
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
  }

  setAttribute(name, value) {
    this.ownerDocument.count.changed++;
    this.attributes.set(name, value);
  }

  removeAttribute(name) {
    this.ownerDocument.count.changed++;
    this.attributes.delete(name);
  }

  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  fire(type) {
    for (const listener of this.listeners.get(type) ?? []) listener.handleEvent({ type, target: this });
  }

  get inner() {
    return this.childNodes.map((node) => node.html).join("");
  }

  get html() {
    const attributes = [...this.attributes].sort().map(([name, value]) => ` ${name}="${escape(value)}"`);
    return `<${this.name}${attributes.join("")}>${this.inner}</${this.name}>`;
  }
}
