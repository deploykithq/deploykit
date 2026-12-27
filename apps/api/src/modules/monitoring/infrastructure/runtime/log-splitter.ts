export interface LogPiece {
  text: string;
  stream: "stdout" | "stderr";
}

const HEADER = 8;
/** Of a line that does not end, such as a progress bar. */
const UNENDED_MAX = 64 * 1024;

/**
 * Splits what Docker sends of a container's output. It arrives cut anywhere,
 * so whatever is incomplete waits for the rest: one per stream.
 *
 * Without a TTY it comes in frames: a header, whose first byte is the stream
 * (1 = stdout, 2 = stderr) and whose bytes 4-7 are the size, and the text. With
 * one there are no frames, only lines, which start with their date.
 */
export class LogSplitter {
  private pending: Buffer = Buffer.alloc(0);
  private framed: boolean | undefined;

  push(chunk: Buffer): LogPiece[] {
    if (chunk.length === 0) return [];
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    this.framed ??= chunk[0]! <= 2;
    return this.framed ? this.frames() : this.lines();
  }

  /** What was left without an end. Of a frame that was cut, nothing. */
  end(): LogPiece[] {
    const rest = this.pending;
    this.pending = Buffer.alloc(0);
    return this.framed || rest.length === 0 ? [] : [{ text: rest.toString(), stream: "stdout" }];
  }

  private frames(): LogPiece[] {
    const pieces: LogPiece[] = [];
    let at = 0;
    while (at + HEADER <= this.pending.length) {
      const end = at + HEADER + this.pending.readUInt32BE(at + 4);
      if (end > this.pending.length) break;
      pieces.push({
        text: this.pending.toString("utf-8", at + HEADER, end),
        stream: this.pending[at] === 2 ? "stderr" : "stdout",
      });
      at = end;
    }
    this.pending = this.pending.subarray(at);
    return pieces;
  }

  private lines(): LogPiece[] {
    const pieces: LogPiece[] = [];
    let at = 0;
    for (let end; (end = this.pending.indexOf(10, at) + 1) > 0; at = end) {
      pieces.push({ text: this.pending.toString("utf-8", at, end), stream: "stdout" });
    }
    this.pending = this.pending.subarray(at);
    return this.pending.length > UNENDED_MAX ? [...pieces, ...this.end()] : pieces;
  }
}
