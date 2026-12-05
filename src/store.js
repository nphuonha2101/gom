'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

class JsonStore {
  constructor(directory) {
    this.directory = directory;
    this.pendingWrites = new Map();
  }

  async read(name, fallback) {
    try {
      const content = await fs.readFile(path.join(this.directory, name), 'utf8');
      return JSON.parse(content);
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }

  write(name, value) {
    const previous = this.pendingWrites.get(name) || Promise.resolve();
    const operation = previous
      .catch(() => {})
      .then(() => this.writeNow(name, value));
    this.pendingWrites.set(name, operation);
    return operation;
  }

  async writeNow(name, value) {
    await fs.mkdir(this.directory, { recursive: true });
    const destination = path.join(this.directory, name);
    const temporary = `${destination}.${process.pid}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await fs.rename(temporary, destination);
  }

  async update(name, updater, fallback) {
    const current = await this.read(name, fallback);
    const next = await updater(current);
    await this.write(name, next);
    return next;
  }
}

module.exports = { JsonStore };
