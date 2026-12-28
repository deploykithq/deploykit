import type { NewContainerLogRowT } from "@/db/schema/index";

/**
 * Lines waiting to be stored, `max` at most. When it is full, the container
 * with the most lines loses its oldest one: a noisy one only pushes out its own.
 */
export class LogBuffer {
  private byContainer = new Map<string, NewContainerLogRowT[]>();
  private size = 0;
  private dropped = 0;

  constructor(private readonly max: number) {}

  add(line: NewContainerLogRowT): void {
    if (this.size >= this.max) this.dropOne();
    const lines = this.byContainer.get(line.containerId);
    if (lines) lines.push(line);
    else this.byContainer.set(line.containerId, [line]);
    this.size++;
  }

  /** Empties it. */
  take(): { lines: NewContainerLogRowT[]; dropped: number } {
    const taken = { lines: [...this.byContainer.values()].flat(), dropped: this.dropped };
    this.byContainer = new Map();
    this.size = this.dropped = 0;
    return taken;
  }

  private dropOne(): void {
    let longest: NewContainerLogRowT[] = [];
    for (const lines of this.byContainer.values()) {
      if (lines.length > longest.length) longest = lines;
    }
    longest.shift();
    this.size--;
    this.dropped++;
  }
}
