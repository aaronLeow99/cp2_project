/**
 * IntersectionObserver for jsdom, which has none. Nothing intersects until a test calls
 * `FakeIntersectionObserver.show(element, ratio)`.
 */
export class FakeIntersectionObserver {
  static instances = new Set<FakeIntersectionObserver>();
  readonly root = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0.5];
  private readonly elements = new Set<Element>();

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.add(this);
  }

  observe(element: Element) {
    this.elements.add(element);
  }

  unobserve(element: Element) {
    this.elements.delete(element);
  }

  disconnect() {
    this.elements.clear();
    FakeIntersectionObserver.instances.delete(this);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** Reports `element` as `ratio` visible (0 to 1) to every observer watching it. */
  static show(element: Element, ratio: number) {
    for (const observer of FakeIntersectionObserver.instances) {
      if (!observer.elements.has(element)) continue;
      const entry = { target: element, isIntersecting: ratio > 0, intersectionRatio: ratio };
      observer.callback(
        [entry as IntersectionObserverEntry],
        observer as unknown as IntersectionObserver,
      );
    }
  }
}
