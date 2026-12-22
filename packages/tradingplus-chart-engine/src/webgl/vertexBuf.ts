/** Growable Float32 vertex writer, reused across frames (no number[] growth, no per-frame Float32Array copy). */
export class F32Buf {
  a = new Float32Array(4096)
  n = 0
  reset(): this {
    this.n = 0
    if (this.a.length > 1 << 21) this.a = new Float32Array(1 << 16)
    return this
  }
  private need(k: number) {
    if (this.n + k <= this.a.length) return
    const b = new Float32Array(Math.max(this.a.length * 2, this.n + k))
    b.set(this.a.subarray(0, this.n))
    this.a = b
  }
  v(x: number, y: number, r: number, g: number, b: number, al: number) {
    this.need(6)
    const a = this.a
    let n = this.n
    a[n++] = x
    a[n++] = y
    a[n++] = r
    a[n++] = g
    a[n++] = b
    a[n++] = al
    this.n = n
  }
}
