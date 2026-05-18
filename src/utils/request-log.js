export class RequestLog {
  constructor(maxEntries = 500) {
    this.entries = [];
    this.maxEntries = maxEntries;
  }

  add(entry) {
    this.entries.push({
      id: this.entries.length + 1,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }
  }

  getRecent(limit = 100) {
    return this.entries.slice(-limit).reverse();
  }

  clear() {
    this.entries = [];
  }
}
