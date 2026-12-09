// A small DOM for presenter tests: parented elements with classes, data, attributes, listeners and
// simple selector queries. Import it before any source module so node() finds document and Node.

class FakeNode {
  constructor() { this.parentElement = null; }
  get isConnected() { return true; }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.childNodes = parent.childNodes.filter((child) => child !== this);
    this.parentElement = null;
  }
}

class FakeText extends FakeNode {
  constructor(text) { super(); this.nodeType = 3; this.text = String(text); }
  get textContent() { return this.text; }
}

const BOOLEAN_PROPERTIES = new Set(["disabled", "hidden", "open"]);
const camel = (name) => name.slice(5).replace(/-([a-z])/gu, (_match, letter) => letter.toUpperCase());

function parseCompound(token) {
  const parts = { tag: "", classes: [], attrs: [] };
  const cleaned = token.replace(/:scope/gu, "").replace(/:not\([^)]*\)/gu, "");
  for (const [, tag, className, id, attr, value] of cleaned.matchAll(/^([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/gu)) {
    if (tag) parts.tag = tag.toUpperCase();
    else if (className) parts.classes.push(className);
    else if (id) parts.attrs.push(["id", id]);
    else if (attr) parts.attrs.push([attr, value]);
  }
  return parts;
}

class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.attributes = {};
    this.dataset = {};
    this.className = "";
    this.childNodes = [];
    this.listeners = {};
    this.style = { setProperty(name, value) { this[name] = String(value); }, removeProperty(name) { delete this[name]; },
      getPropertyValue(name) { return typeof this[name] === "string" ? this[name] : ""; }, getPropertyPriority() { return ""; } };
    const element = this;
    const names = () => element.className.split(/\s+/u).filter(Boolean);
    this.classList = {
      toggle(name, force) {
        const set = new Set(names());
        const on = force ?? !set.has(name);
        if (on) set.add(name); else set.delete(name);
        element.className = [...set].join(" ");
        return on;
      },
      add(...list) { for (const name of list) this.toggle(name, true); },
      remove(...list) { for (const name of list) this.toggle(name, false); },
      contains: (name) => names().includes(name)
    };
  }
  get children() { return this.childNodes.filter((child) => child instanceof FakeElement); }
  get firstElementChild() { return this.children[0] ?? null; }
  get nodeName() { return this.tagName; }
  get textContent() { return this.childNodes.map((child) => child.textContent).join(""); }
  set textContent(value) { this.replaceChildren(); if (String(value)) this.append(String(value)); }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name.startsWith("data-")) this.dataset[camel(name)] = String(value);
    if (BOOLEAN_PROPERTIES.has(name)) this[name] = true;
    if (name === "value" || name === "id" || name === "type") this[name] = String(value);
  }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  removeAttribute(name) { delete this.attributes[name]; if (BOOLEAN_PROPERTIES.has(name)) this[name] = false; }
  toggleAttribute(name, force) { const on = force ?? !this.hasAttribute(name); if (on) this.setAttribute(name, ""); else this.removeAttribute(name); return on; }
  append(...nodes) {
    for (const item of nodes) {
      const child = item instanceof FakeNode ? item : new FakeText(item);
      child.remove();
      child.parentElement = this;
      this.childNodes.push(child);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.childNodes) child.parentElement = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  replaceWith(node) {
    const parent = this.parentElement;
    if (!parent) return;
    node.remove();
    parent.childNodes[parent.childNodes.indexOf(this)] = node;
    node.parentElement = parent;
    this.parentElement = null;
  }
  insertBefore(node, reference) {
    node.remove();
    const index = this.childNodes.indexOf(reference);
    this.childNodes.splice(index < 0 ? this.childNodes.length : index, 0, node);
    node.parentElement = this;
    return node;
  }
  contains(node) { for (let current = node; current; current = current.parentElement) if (current === this) return true; return false; }
  matchesCompound(parts) {
    if (parts.tag && parts.tag !== this.tagName) return false;
    if (!parts.classes.every((name) => this.classList.contains(name))) return false;
    return parts.attrs.every(([name, value]) => {
      const actual = name.startsWith("data-") && Object.hasOwn(this.dataset, camel(name)) ? this.dataset[camel(name)]
        : BOOLEAN_PROPERTIES.has(name) && this[name] ? "" : this.getAttribute(name);
      return actual !== null && actual !== undefined && (value === undefined || String(actual) === value);
    });
  }
  matches(selector) {
    return selector.split(",").some((alternative) => {
      const compounds = alternative.trim().split(/\s*>\s*|\s+/u).filter(Boolean).map(parseCompound);
      if (!compounds.length || !this.matchesCompound(compounds.at(-1))) return false;
      let ancestor = this.parentElement;
      for (let index = compounds.length - 2; index >= 0; index -= 1) {
        while (ancestor && !ancestor.matchesCompound(compounds[index])) ancestor = ancestor.parentElement;
        if (!ancestor) return false;
        ancestor = ancestor.parentElement;
      }
      return true;
    });
  }
  closest(selector) { for (let current = this; current; current = current.parentElement) if (current.matches(selector)) return current; return null; }
  querySelectorAll(selector) {
    const found = [];
    const walk = (element) => { for (const child of element.children) { if (child.matches(selector)) found.push(child); walk(child); } };
    walk(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  removeEventListener(type, listener) { this.listeners[type] = (this.listeners[type] ?? []).filter((entry) => entry !== listener); }
  dispatchEvent(event) { for (const listener of [...(this.listeners[event.type] ?? [])]) listener(event); return true; }
  focus() {}
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; }
}

globalThis.Node ??= FakeNode;
globalThis.document ??= {
  createElement: (tag) => new FakeElement(tag),
  createElementNS: (_namespace, tag) => new FakeElement(tag),
  createTextNode: (text) => new FakeText(text),
  addEventListener() {},
  removeEventListener() {},
  activeElement: null
};

/** Run an element's listeners for one event, and wait for the async ones. */
export async function fire(element, type, extra = {}) {
  const event = { type, target: element, currentTarget: element, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
  await Promise.all((element.listeners[type] ?? []).map((listener) => listener(event)));
  return event;
}

/** Every descendant that matches a selector, or a predicate. */
export function all(root, test) {
  return typeof test === "string" ? root.querySelectorAll(test) : root.querySelectorAll("*").filter(test);
}

/** A task scope like the kernel's: listeners attach to their target, children dispose with their owner. */
export function createScope() {
  const owned = [];
  const children = [];
  const scope = {
    disposed: false,
    listen(target, type, listener) { target?.addEventListener?.(type, listener); },
    own(release) { owned.push(release); },
    child() { const child = createScope(); children.push(child); return child; },
    dispose() {
      if (scope.disposed) return;
      scope.disposed = true;
      for (const child of children) child.dispose();
      for (const release of owned.splice(0).reverse()) release();
    }
  };
  return scope;
}

export const element = (tag) => new FakeElement(tag);
