import { cellKey, cellSpan, graphemes, occupiedCell, wrap, writePlan } from '../shared/world.js';
import { translatePoint } from '../shared/relocation.js';
import { writeKind } from './usage-patterns.js';

export const LIMITS = Object.freeze({
  request: { ratePerSecond: 80, burst: 160 },
  write: { ratePerSecond: 12, burst: 64 },
  move: { ratePerSecond: 320, burst: 640 },
  read: { ratePerSecond: 32768, burst: 49152 },
  network: {
    request: { ratePerSecond: 160, burst: 320 },
    write: { ratePerSecond: 24, burst: 128 },
    move: { ratePerSecond: 640, burst: 1280 },
    read: { ratePerSecond: 65536, burst: 98304 },
    create: { ratePerSecond: 1, burst: 8 },
    sessions: 8,
  },
  atomicGraphemes: 64, atomicUtf16: 4096, clearAddresses: 128,
  recentAddresses: 512, recentOrigins: 16, coordinateEditsPerSession: 4096,
});
export const limits = LIMITS;

export class PolicyError extends Error {
  constructor(code, message, { status = 400, retryAfterMs = 0 } = {}) {
    super(message); this.name = 'PolicyError';
    this.code = code; this.status = status; this.retryAfterMs = retryAfterMs;
  }
}

/** A time budget shared by every transport, independent of a client's label. */
export class Budget {
  constructor({ rate, capacity, now = Date.now }) {
    if (!(rate > 0) || !(capacity > 0)) throw new TypeError('Budget rate and capacity must be positive.');
    this.rate = rate; this.capacity = capacity; this.now = now;
    this.tokens = capacity; this.updatedAt = now();
  }
  refill() {
    const time = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + Math.max(0, time - this.updatedAt) * this.rate / 1000);
    this.updatedAt = Math.max(this.updatedAt, time);
  }
  check(cost = 1) {
    if (!Number.isFinite(cost) || cost < 0) throw new TypeError('Budget cost must be finite and non-negative.');
    if (cost > this.capacity) throw new PolicyError('TOO_LARGE', '한 번의 행동이 허용 범위를 넘었습니다.', { status: 413 });
    this.refill();
    if (cost > this.tokens + 1e-9) {
      throw new PolicyError('RATE_LIMITED', '행동이 너무 빠릅니다. 잠시 기다린 뒤 다시 시도하세요.', {
        status: 429, retryAfterMs: Math.max(1, Math.ceil((cost - this.tokens) * 1000 / this.rate)),
      });
    }
    return true;
  }
  spend(cost = 1) { this.check(cost); this.tokens = Math.max(0, this.tokens - cost); }
  refund(cost) { this.refill(); this.tokens = Math.min(this.capacity, this.tokens + cost); }
}

const budget = (limit, now) => new Budget({ rate: limit.ratePerSecond, capacity: limit.burst, now });
function consumeTogether(budgets, cost, admit) {
  let failure;
  for (const item of budgets.filter(Boolean)) {
    try { item.check(cost); }
    catch (error) {
      if (!(error instanceof PolicyError)) throw error;
      if (!failure || error.retryAfterMs > failure.retryAfterMs) failure = error;
    }
  }
  if (failure) throw failure;
  admit?.();
  for (const item of budgets.filter(Boolean)) item.spend(cost);
}

/** Entries survive disconnects; reconnecting does not refill an address's burst. */
export class NetworkBudgets {
  constructor({ now = Date.now, idleMs = 600_000, maxEntries = 10_000 } = {}) {
    this.now = now; this.idleMs = Math.max(600_000, idleMs); this.maxEntries = maxEntries; this.entries = new Map();
  }
  get(key) {
    if (typeof key !== 'string' || !key) throw new TypeError('A resolved network key is required.');
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.maxEntries) this.prune();
      if (this.entries.size >= this.maxEntries) throw new PolicyError('SERVER_BUSY', '새 참여 요청이 많습니다. 잠시 뒤 다시 접속해 주세요.', { status: 503, retryAfterMs: 1000 });
      entry = { key, sessions: 0, touchedAt: this.now() };
      for (const kind of ['request', 'write', 'move', 'read', 'create']) entry[kind] = budget(LIMITS.network[kind], this.now);
      this.entries.set(key, entry);
    }
    entry.touchedAt = this.now();
    return entry;
  }
  acquire(key) {
    const entry = this.get(key);
    if (entry.sessions >= LIMITS.network.sessions) throw new PolicyError('TOO_MANY_SESSIONS', '같은 접속 주소의 동시 참여 수를 넘었습니다.', { status: 429, retryAfterMs: 1000 });
    entry.create.spend(); entry.sessions++;
    return entry;
  }
  release(key) {
    const entry = typeof key === 'string' ? this.entries.get(key) : key;
    if (entry) { entry.sessions = Math.max(0, entry.sessions - 1); entry.touchedAt = this.now(); }
  }
  prune() {
    const cutoff = this.now() - this.idleMs;
    for (const [key, entry] of this.entries) if (entry.sessions === 0 && entry.touchedAt < cutoff) this.entries.delete(key);
  }
}

const forbidden = message => { throw new PolicyError('OUT_OF_REACH', message, { status: 403 }); };
const position = (x, y) => {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new PolicyError('BAD_POSITION', '셀 좌표는 정수여야 합니다.');
};
const samePoint = (a, b) => a.x === b.x && a.y === b.y;
const shortest = (distance, extent) => wrap(distance + extent / 2, extent) - extent / 2;

export class ParticipantPolicy {
  constructor({ world, peer, now = Date.now, network, admitAction, isVisible = () => true }) {
    if (!world || !peer) throw new TypeError('World and peer are required.');
    this.world = world; this.peer = peer; this.network = network; this.isVisible = isVisible; this.admitAction = admitAction;
    this.request = budget(LIMITS.request, now);
    this.write = budget(LIMITS.write, now);
    this.move = budget(LIMITS.move, now);
    this.read = budget(LIMITS.read, now);
    this.now = now; this.jumpUntil = 0;
    this.recent = new Map(); this.carets = new Map(); this.origins = new Set([peer.x]);
  }
  // Only an internal transport adapter may mark its already-accounted network
  // request. Actor throttling still applies; clients cannot select this flag.
  acceptRequest({ networkCharged = false, message } = {}) {
    this.charge(null, [this.request, networkCharged === true ? null : this.network?.request], 1, undefined, message);
  }
  charge(kind, budgets, cost, admit, request) {
    try { consumeTogether(budgets, cost, admit); }
    catch (error) {
      this.usage?.denied(kind, error, request);
      throw error;
    }
  }
  // A heart is a small public gesture: charged like a cursor move, at most one per 800 ms.
  acceptCare() {
    const time = this.now();
    if (time < (this.careUntil || 0)) throw new PolicyError('CARE_COOLDOWN', '잠시 뒤 다시 눌러 주세요.', { status: 429, retryAfterMs: Math.ceil(this.careUntil - time) });
    this.charge('other', [this.move, this.network?.move], 1, () => this.admitAction?.(1, this.peer, this.peer));
    this.careUntil = time + 800;
  }
  acceptJump() {
    const time = this.now();
    if (time < this.jumpUntil) throw new PolicyError('JUMP_COOLDOWN', '착지 후 다시 점프할 수 있습니다.', { status: 429, retryAfterMs: Math.ceil(this.jumpUntil - time) });
    this.charge('other', [this.move, this.network?.move], 1, () => this.admitAction?.(1, this.peer, this.peer));
    this.jumpUntil = time + 480;
  }
  acceptObservation(count) {
    if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('Observation cost must be a non-negative address count.');
    this.charge('other', [this.read, this.network?.read], count);
  }
  assertEpoch(epoch) {
    if (epoch !== this.world.epoch) throw new PolicyError('STALE_EPOCH', '세계 크기가 바뀌었습니다. 새 지도를 확인하고 다시 입력하세요.', { status: 409 });
  }
  canonical(x, y) { position(x, y); return { x: wrap(x, this.world.width), y: wrap(y, this.world.height) }; }
  visible(point) { if (!this.isVisible(point.x, point.y)) forbidden('현재 보이는 범위에서만 글을 바꿀 수 있습니다.'); }
  rememberOrigin(x) {
    this.origins.delete(x); this.origins.add(x);
    while (this.origins.size > LIMITS.recentOrigins) this.origins.delete(this.origins.values().next().value);
  }
  prior(id) {
    if (typeof id !== 'string' || !id || id.length > 100) throw new PolicyError('BAD_ID', '입력 식별자가 필요합니다.');
    return this.world.prior(this.peer.id, id);
  }
  resetTopology() { this.recent.clear(); this.carets.clear(); this.origins.clear(); this.rememberOrigin(this.peer.x); }
  relocate(relocation) {
    const moved = values => new Map([...values.values()].map(p => {
      const next = translatePoint(p, relocation); return [cellKey(next.x, next.y), next];
    }));
    this.recent = moved(this.recent); this.carets = moved(this.carets);
    this.origins = new Set([...this.origins].map(x => x + relocation.dx));
  }
  remap(resize, oldCursor) {
    this.corrections?.reset();
    const recent = new Map();
    for (const p of this.recent.values()) {
      const mapped = resize.mapping(p.x, p.y);
      if (!mapped) continue;
      for (const cell of this.world.spanAt(mapped.x, mapped.y)) recent.set(cellKey(cell.x, cell.y), { x: cell.x, y: cell.y });
    }
    this.recent = recent;
    while (this.recent.size > LIMITS.recentAddresses) this.recent.delete(this.recent.keys().next().value);
    this.carets = new Map([...this.carets.values()].map(p => {
      const next = resize.cursorMapping(p); return [cellKey(next.x, next.y), next];
    }));
    this.origins = new Set([...this.origins].map(x => resize.cursorMapping({ x, y: oldCursor.y }).x));
    this.rememberOrigin(this.peer.x);
  }

  /** Internal, server-derived plan. Clients never supply its coordinates. */
  acceptCursorPlan(plan, id, { landing = false } = {}) {
    const { operation, next, native } = plan;
    if (!operation) {
      const result = this.acceptMove({ ...next.cursor, epoch: this.world.epoch }, { native, landing });
      if (plan.resetTrail) this.corrections?.reset();
      return result;
    }
    const from = operation.type === 'write'
      ? writePlan(operation.text, operation.x, operation.y, this.world, { lineStartX: operation.lineStartX }).cursor : this.peer;
    const cost = Math.min(LIMITS.move.burst, Math.hypot(shortest(next.cursor.x - from.x, this.world.width), shortest(next.cursor.y - from.y, this.world.height)));
    const kind = operation.type === 'erase' ? 'erase' : writeKind(operation.text, operation.clear?.length > 0);
    this.charge(kind, [this.move, this.network?.move], cost);
    const saved = { x: this.peer.x, y: this.peer.y };
    let result;
    try {
      if (operation.type === 'erase') Object.assign(this.peer, next.cursor);
      const message = { ...operation, id, epoch: this.world.epoch, layout: 2 };
      result = operation.type === 'write'
        ? this.acceptWrite(message, { native, trail: this.corrections, backward: plan.backward })
        : this.acceptErase(message, plan.backward ? this.corrections : undefined);
      if (plan.resetTrail) this.corrections?.reset();
    } catch (error) {
      Object.assign(this.peer, saved); this.move.refund(cost); this.network?.move.refund(cost); throw error;
    }
    Object.assign(this.peer, next.cursor);
    return { ...result, cursor: { ...next.cursor } };
  }
  acceptMove({ x, y, epoch, intent }, { native = false, landing = false } = {}) {
    this.assertEpoch(epoch);
    const point = this.canonical(x, y);
    if (intent !== undefined && intent !== 'native-caret') throw new PolicyError('BAD_MOVE', '알 수 없는 이동 의도입니다.');
    if (intent === 'native-caret') {
      if (!samePoint(point, this.peer) && !this.carets.has(cellKey(point.x, point.y))) {
        forbidden('네이티브 커서는 알려진 입력 경계로만 이동할 수 있습니다.');
      }
    }
    const distance = Math.hypot(shortest(point.x - this.peer.x, this.world.width), shortest(point.y - this.peer.y, this.world.height));
    // Only the server can mark the first placement of a new browser session.
    // Its temporary world-centre spawn is not travel. Budget a landing for each
    // admitted session on the same network and leave room for the first drag.
    // Session creation, observation and all subsequent move limits still apply.
    const ceiling = landing ? LIMITS.network.move.burst / (2 * LIMITS.network.sessions) : LIMITS.move.burst;
    const cost = Math.min(distance, ceiling);
    this.charge('move', [this.move, this.network?.move], cost,
      cost ? () => this.admitAction?.(1, point, this.peer) : undefined);
    this.peer.x = point.x; this.peer.y = point.y;
    if (native) {
      this.carets.set(cellKey(point.x, point.y), { ...point });
      while (this.carets.size > LIMITS.recentAddresses) this.carets.delete(this.carets.keys().next().value);
    } else if (intent !== 'native-caret') {
      this.recent.clear(); this.carets.clear(); this.rememberOrigin(point.x);
    }
    if (distance) this.usage?.accepted('move');
    return { cursor: { ...point }, cost };
  }
  // Coordinate clients choose opaque IDs. A session retains only ID strings
  // after the durable receipt expires. Cursor ordinals and HTTP turn IDs have
  // their own replay fences, so they do not consume this legacy session budget.
  acceptCoordinateEdit(message) {
    this.coordinateIds ??= new Set();
    if (this.coordinateIds.has(message.id)) {
      const receipt = this.prior(message.id);
      if (receipt) return receipt;
      throw new PolicyError('IDEMPOTENCY_EXPIRED', '이전 입력의 보관 기간이 끝났습니다.', {status: 409});
    }
    if (this.coordinateIds.size >= LIMITS.coordinateEditsPerSession) {
      throw new PolicyError('SESSION_EDIT_LIMIT', '새 세션을 열어 입력을 계속하세요.', {status: 409});
    }
    const result = message.type === 'write' ? this.acceptWrite(message) : this.acceptErase(message);
    this.coordinateIds.add(message.id);
    return result;
  }
  acceptWrite(message, { native = false, trail, backward } = {}) {
    const prior = this.prior(message.id);
    if (prior) return prior;
    this.assertEpoch(message.epoch);
    if (message.layout !== 2) throw new PolicyError('CLIENT_UPDATE_REQUIRED', '입력 방식이 업데이트되었습니다. 페이지를 새로고침해 주세요.', { status: 409 });
    const origin = this.canonical(message.x, message.y), { text } = message;
    if (typeof text !== 'string') throw new PolicyError('BAD_TEXT', '입력 내용은 문자열이어야 합니다.');
    if (text.length > LIMITS.atomicUtf16) throw new PolicyError('TOO_LARGE', '한 번의 입력 원문은 4096 UTF-16 단위까지 허용됩니다.', { status: 413 });
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)) throw new PolicyError('BAD_TEXT', '제어 문자는 입력할 수 없습니다.');
    const normalized = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
    const count = graphemes(normalized).length;
    if (count > LIMITS.atomicGraphemes) throw new PolicyError('TOO_LARGE', '한 번에 64자까지 확정할 수 있습니다. 큰 입력은 나누어 보내세요.', { status: 413 });
    const clear = message.clear === undefined ? [] : message.clear;
    if (!Array.isArray(clear)) throw new PolicyError('BAD_CLEAR', '삭제 주소는 배열이어야 합니다.');
    if (clear.length > LIMITS.clearAddresses) throw new PolicyError('TOO_LARGE', '한 번에 지울 주소 범위를 넘었습니다.', { status: 413 });
    if (!count && !clear.length) throw new PolicyError('EMPTY_EDIT', '변경할 글자가 없습니다.', { status: 422 });
    if (!samePoint(origin, this.peer) && !this.recent.has(cellKey(origin.x, origin.y))
      && !(native && this.carets.has(cellKey(origin.x, origin.y)))) forbidden('현재 커서 또는 최근 입력 문맥에서만 쓸 수 있습니다.');
    let lineStartX = origin.x;
    if (message.lineStartX !== undefined) {
      position(message.lineStartX, origin.y); lineStartX = wrap(message.lineStartX, this.world.width);
      if (lineStartX !== this.peer.x && !this.origins.has(lineStartX)) forbidden('알려진 글쓰기 시작 열을 사용해야 합니다.');
    }
    const plan = writePlan(text, origin.x, origin.y, this.world, { lineStartX });
    const removed = new Set();
    for (const address of clear) {
      if (!address || typeof address !== 'object' || Array.isArray(address)) throw new PolicyError('BAD_CLEAR', '잘못된 삭제 주소입니다.');
      position(address.x, address.y);
      if (address.x < 0 || address.y < 0 || address.x >= this.world.width || address.y >= this.world.height) throw new PolicyError('BAD_CLEAR', '삭제 주소는 현재 세계 안에 있어야 합니다.');
      if (!this.recent.has(cellKey(address.x, address.y))) forbidden('직접 입력한 최근 문맥의 범위만 치환할 수 있습니다.');
      const span = cellSpan((x, y) => this.world.getCell(x, y), address.x, address.y, this.world);
      const head = span.find(cell => cell.width === 2) || span[0] || address;
      removed.add(cellKey(head.x, head.y));
    }
    if (removed.size > LIMITS.atomicGraphemes) throw new PolicyError('TOO_LARGE', '한 번에 64개 글자까지 치환할 수 있습니다.', { status: 413 });
    // A native IME commit can finish beyond the current screen. Its bounded
    // sequential typing path is derived by the server, not supplied as an
    // arbitrary address list. Following that path does not reveal intermediate
    // views. Explicit replacement addresses must belong to the bounded recent
    // input context, which the native editor may retain beyond the screen edge.
    const cost = Math.max(count, removed.size, 1);
    const kind = writeKind(text, clear.length > 0);
    this.charge(kind, [this.write, this.network?.write], cost, () => this.admitAction?.(
      Math.max(1, cost / 8), plan.cursor, this.peer, [...plan.cells, ...clear]));
    let result;
    try { this.world.persistAuthor(this.peer.id); result = this.world.applyWrite({ author: this.peer.id, id: message.id, epoch: message.epoch,
      ...origin, text, clear, lineStartX, trail, backward }); }
    catch (error) { this.write.refund(cost); this.network?.write.refund(cost); throw error; }
    if (this.usage && !result.duplicate) this.usage.accepted(kind, count, kind === 'write' && /\S/u.test(normalized));
    this.peer.x = result.cursor.x; this.peer.y = result.cursor.y;
    this.rememberOrigin(lineStartX);
    // Native selection may place its caret at an unchanged suffix, rather
    // than the end of the replacement. Retain bounded, server-known edges
    // separately from addresses authorized for range replacement.
    for (const point of [origin, plan.cursor, ...plan.steps.flatMap(step => [step.from, step.to])]) {
      const key = cellKey(point.x, point.y);
      this.carets.delete(key); this.carets.set(key, { x: point.x, y: point.y });
    }
    while (this.carets.size > LIMITS.recentAddresses) this.carets.delete(this.carets.keys().next().value);
    for (const cell of result.cells) {
      const key = cellKey(cell.x, cell.y);
      this.recent.delete(key);
      if (occupiedCell(cell) && cell.version === result.seq) this.recent.set(key, { x: cell.x, y: cell.y });
    }
    while (this.recent.size > LIMITS.recentAddresses) this.recent.delete(this.recent.keys().next().value);
    return result;
  }
  acceptErase(message, trail) {
    const prior = this.prior(message.id);
    if (prior) return prior;
    this.assertEpoch(message.epoch);
    if (message.layout !== 2) throw new PolicyError('CLIENT_UPDATE_REQUIRED', '페이지를 새로고침해 주세요.', { status: 409 });
    const point = this.canonical(message.x, message.y);
    let allowed = samePoint(point, this.peer);
    if (!allowed && message.intent === 'backspace') {
      const previous = { x: wrap(this.peer.x - 1, this.world.width), y: this.peer.y };
      const cell = this.world.getCell(previous.x, previous.y);
      if (cell?.width === 0) previous.x = cell.leadX;
      allowed = samePoint(point, previous);
    }
    if (!allowed) forbidden('현재 칸 또는 바로 앞 글자만 지울 수 있습니다.');
    const span = cellSpan((x, y) => this.world.getCell(x, y), point.x, point.y, this.world);
    for (const cell of span.length ? span : [point]) this.visible(cell);
    this.charge('erase', [this.write, this.network?.write], 1, () => this.admitAction?.(1, point, this.peer, span.length ? span : [point]));
    let result;
    try { result = this.world.erase({ author: this.peer.id, id: message.id, epoch: message.epoch, ...point, trail }); }
    catch (error) { this.write.refund(1); this.network?.write.refund(1); throw error; }
    if (!result.duplicate) this.usage?.accepted('erase');
    this.peer.x = point.x; this.peer.y = point.y;
    for (const cell of result.cells) this.recent.delete(cellKey(cell.x, cell.y));
    return result;
  }
}
