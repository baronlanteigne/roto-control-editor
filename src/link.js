import { StreamParser, RC_OK, ReplyMismatch } from './protocol.js';

export class RotoTimeout extends Error {
  constructor(label) {
    super(`no reply to "${label}"`);
    this.name = 'RotoTimeout';
    this.label = label;
  }
}

export class RotoError extends Error {
  constructor(label, rc) {
    super(`"${label}" refused (code ${rc.toString(16).toUpperCase().padStart(2, '0')})`);
    this.name = 'RotoError';
    this.label = label;
    this.rc = rc;
  }
}

/** A queued request that was never sent: an earlier one failed (cause) and the queue was dropped. */
export class RotoDropped extends Error {
  constructor(label, cause) {
    super(`"${label}" wasn't sent: ${cause.message}`);
    this.name = 'RotoDropped';
    this.label = label;
    this.cause = cause;
  }
}

/**
 * Requests over a transport { write(bytes), onData(fn) }: one at a time, with a timeout: timeoutMs, or slowTimeoutMs for a
 * command marked slow (a config write: on Roto, a control with step names takes 0.6–0.9 s to set or clear, measured).
 * After a timeout, a reply out of step or a failed write, everything queued is dropped, and nothing more is sent until
 * the line has been quiet for quietMs: a late reply then can't be taken for the next request's answer. A line that never
 * goes quiet is waited on for maxHushMs at most, so requests don't stay queued forever.
 */
export class RotoLink {
  /**
   * onMessage(message): Roto's own messages. onDrop(error): the queue was dropped.
   * onError(error): a throw from onMessage or onDrop (it never stops the link).
   */
  constructor(transport, {
    timeoutMs = 500, slowTimeoutMs = 2000, quietMs = 100, maxHushMs = 1000, onMessage = () => {}, onDrop = () => {}, onError = (e) => console.error(e),
  } = {}) {
    Object.assign(this, { transport, timeoutMs, slowTimeoutMs, quietMs, maxHushMs, onMessage, onDrop, onError });
    this.parser = new StreamParser();
    this.queue = [];
    this.inflight = null;
    this.hushed = false;   // after a drop, until the line is quiet
    this.hushTimer = null;
    this.hushCap = null;   // ends the wait maxHushMs after it began, quiet or not
    this.jobs = Promise.resolve();
    this.jobCount = 0;
    transport.onData((bytes) => this._data(bytes));
  }

  /** No exclusive job, and nothing in flight, queued or waiting for quiet. */
  get idle() {
    return !this.inflight && !this.queue.length && !this.hushed && !this.jobCount;
  }

  /** Resolves with command.decode(reply) (or undefined); rejects with RotoError, RotoTimeout, RotoDropped or a transport error. */
  request(command) {
    return new Promise((resolve, reject) => {
      this.queue.push({ command, resolve, reject });
      this._pump();
    });
  }

  /**
   * Runs fn() once every exclusive job started before it has finished, so the requests of two jobs never mix (two config
   * sessions must not overlap). Plain requests aren't held. Never start an exclusive job inside one: it would wait for itself.
   */
  exclusive(fn) {
    this.jobCount++;
    const run = this.jobs.then(async () => {
      try {
        return await fn();
      } finally {
        this.jobCount--;   // before run settles, so idle is right when the caller resumes
      }
    });
    this.jobs = run.catch(() => {});
    return run;
  }

  _pump() {
    if (this.hushed || this.inflight || !this.queue.length) return;
    const job = this.queue.shift();
    this.inflight = job;
    this.parser.expect = job.command.replyLength;
    job.timer = setTimeout(() => this._dropAll(job, new RotoTimeout(job.command.label)),
      job.command.slow ? this.slowTimeoutMs : this.timeoutMs);
    Promise.resolve()
      .then(() => this.transport.write(job.command.tx))
      .catch((e) => this._dropAll(job, e));
  }

  _data(bytes) {
    if (this.hushed) return this._hush();   // a late reply, or part of one: wait for quiet again
    for (const ev of this.parser.push(bytes)) {
      if (ev.kind === 'reply') this._settle(ev.bytes);
      else if (ev.kind === 'message') {
        try {
          this.onMessage(ev);
        } catch (e) {
          this.onError(e);
        }
      }
    }
  }

  _settle(reply) {
    const job = this.inflight;
    if (!job) return;
    if (reply[1] !== RC_OK) return this._finish(job, () => job.reject(new RotoError(job.command.label, reply[1])));
    let value;
    try {
      value = job.command.decode ? job.command.decode(reply) : undefined;
    } catch (e) {
      if (e instanceof ReplyMismatch) return this._dropAll(job, e);   // every reply after this one would be shifted
      return this._finish(job, () => job.reject(e));
    }
    this._finish(job, () => job.resolve(value));
  }

  _finish(job, settle) {
    clearTimeout(job.timer);
    this.inflight = null;
    settle();
    this._pump();
  }

  /** The device stopped answering, replies are out of step, or the port broke: fail this request and drop the queue. */
  _dropAll(job, error) {
    if (this.inflight !== job) return;
    clearTimeout(job.timer);
    this.inflight = null;
    const queued = this.queue.splice(0);
    this._hush();
    job.reject(error);
    for (const q of queued) q.reject(new RotoDropped(q.command.label, error));
    try {
      this.onDrop(error);
    } catch (e) {
      this.onError(e);
    }
  }

  /** Ignores the line until nothing has arrived for quietMs (or maxHushMs after this began), then sends what's queued. */
  _hush() {
    if (!this.hushed) this.hushCap = setTimeout(() => this._unhush(), this.maxHushMs);
    this.hushed = true;
    this.parser.reset();
    clearTimeout(this.hushTimer);
    this.hushTimer = setTimeout(() => this._unhush(), this.quietMs);
  }

  _unhush() {
    clearTimeout(this.hushTimer);
    clearTimeout(this.hushCap);
    this.hushed = false;
    this.parser.reset();
    this._pump();
  }
}
