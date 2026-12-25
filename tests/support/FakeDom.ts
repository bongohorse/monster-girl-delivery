import { vi } from 'vitest';

type FakeEventHandler = (event: Event) => void;

/** As much of an element as the Director bar uses. */
export class FakeElement {
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string | undefined> = {};
  readonly style: Record<string, string> = {};
  checked = false;
  className = '';
  hidden = false;
  removed = false;
  textWriteCount = 0;
  title = '';
  type = '';
  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<FakeEventHandler>>();
  private text = '';

  constructor(readonly ownerDocument: FakeDocument) {}

  get textContent(): string {
    return this.text;
  }

  set textContent(value: string) {
    this.text = value;
    this.textWriteCount += 1;
  }

  append(...children: FakeElement[]): void {
    this.children.push(...children);
  }

  addEventListener(type: string, handler: FakeEventHandler): void {
    const handlers = this.listeners.get(type) ?? new Set<FakeEventHandler>();
    handlers.add(handler);
    this.listeners.set(type, handlers);
  }

  removeEventListener(type: string, handler: FakeEventHandler): void {
    this.listeners.get(type)?.delete(handler);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  remove(): void {
    this.removed = true;
  }

  dispatch(type: string) {
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    for (const handler of this.listeners.get(type) ?? []) handler(event as unknown as Event);
    return event;
  }

  /** The control whose description starts with these words, wherever it sits. */
  find(description: string): FakeElement {
    const found = this.search(description);
    if (!found) throw new Error(`There is no control "${description}".`);
    return found;
  }

  private search(description: string): FakeElement | null {
    if (this.getAttribute('aria-label')?.startsWith(description)) return this;
    for (const child of this.children) {
      const found = child.search(description);
      if (found) return found;
    }
    return null;
  }
}

export class FakeDocument {
  createElement(): FakeElement {
    return new FakeElement(this);
  }
}
