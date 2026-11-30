import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';
import { graphemes, graphemeWidth } from '../shared/world.js';

const integer = (min, max) => z.number().int().min(min).max(max);
const identifier = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const duration = (min, max) => z.tuple([integer(min, max), integer(min, max)])
  .refine(([a, b]) => a <= b, '최솟값은 최댓값 이하여야 합니다.');
const text = z.string().min(1).max(256).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), '제어 문자는 사용할 수 없습니다.');
const actionStep = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move'), dx: integer(-8, 8), dy: integer(-8, 8), rotate: z.boolean().optional() }).strict()
    .refine(step => step.dx !== 0 || step.dy !== 0, '이동 거리는 0일 수 없습니다.'),
  z.object({ type: z.literal('turn') }).strict(),
  z.object({ type: z.literal('wait'), ms: duration(0, 5000) }).strict(),
  z.object({ type: z.literal('jump') }).strict(),
  z.object({ type: z.literal('type'), text }).strict(),
  z.object({ type: z.literal('choose'), list: identifier }).strict(),
  z.object({ type: z.literal('special'), name: z.enum(['picture', 'creature']) }).strict(),
]);
export const gmConfigSchema = z.object({
  version: z.literal(1),
  identity: z.object({ id: identifier, name: z.string().min(1).max(24).regex(/^[^\u0000-\u001f\u007f]+$/u) }).strict(),
  rhythm: z.object({ stepPauseMs: duration(250, 5000), idlePollMs: duration(250, 5000), nearbyCells: integer(1, 16), specialCooldownMs: integer(30000, 86400000) }).strict(),
  states: z.array(z.object({
    id: identifier, label: text, weight: integer(1, 100), durationMs: duration(2000, 120000),
    actions: z.array(identifier).min(1).max(20),
  }).strict()).min(1).max(12),
  events: z.array(z.object({
    action: identifier, intervalMs: duration(30000, 86400000), condition: z.enum(['always', 'near', 'empty', 'text']),
  }).strict()).max(20),
  phrases: z.record(identifier, z.array(text).min(1).max(100)),
  pictures: z.array(text).min(1).max(20),
  animation: z.object({ frames: z.array(text).min(1).max(8), frameMs: integer(200, 2000),
    trail: text.max(4), advance: integer(1, 8) }).strict(),
  actions: z.record(identifier, z.object({ label: text, cooldownMs: integer(0, 86400000), sequence: z.array(actionStep).min(1).max(16) }).strict()),
}).strict().superRefine((config, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: 'custom', path, message });
  if (Object.keys(config.actions).length > 60 || Object.keys(config.phrases).length > 30) issue([], '행동은 최대 60개, 문구 목록은 최대 30개입니다.');
  if (new Set(config.states.map(state => state.id)).size !== config.states.length) issue(['states'], '상태 id가 중복되었습니다.');
  for (const [index, state] of config.states.entries()) {
    for (const id of state.actions) {
      const action = config.actions[id];
      if (!action) issue(['states', index, 'actions'], '정의되지 않은 행동 ' + id);
      else if (action.sequence.some(step => ['choose', 'type', 'special'].includes(step.type))) issue(['states', index, 'actions'], '생활 상태에는 글쓰기나 특수 행동을 넣을 수 없습니다. 이벤트를 사용하세요.');
    }
  }
  if (new Set(config.events.map(event => event.action)).size !== config.events.length) issue(['events'], '사건의 행동 id가 중복되었습니다.');
  if (graphemes(config.animation.trail).length !== 1 || graphemeWidth(config.animation.trail) !== 1 || config.animation.trail.includes('\n')) issue(['animation', 'trail'], '꼬리는 한 칸을 차지하는 문자 하나여야 합니다.');
  for (const [index, event] of config.events.entries()) {
    if (!config.actions[event.action]) issue(['events', index, 'action'], '정의되지 않은 행동 ' + event.action);
  }
  for (const [id, action] of Object.entries(config.actions)) {
    let durationMs = 0, letters = 0, specials = 0;
    for (const step of action.sequence) {
      if (step.type === 'wait') durationMs += step.ms[1];
      if (step.type === 'jump') durationMs += 480;
      if (step.type === 'move') durationMs += Math.ceil(Math.hypot(step.dx, step.dy) * 1000 / 160);
      if (step.type === 'type') letters += graphemes(step.text).length;
      if (step.type === 'choose') {
        if (!config.phrases[step.list]) issue(['actions', id, 'sequence'], '없는 문구 목록 ' + step.list);
        else letters += Math.max(...config.phrases[step.list].map(value => graphemes(value).length));
      }
      if (step.type === 'special') {
        specials++;
        if (step.name === 'creature') durationMs += config.animation.frames.length * (config.animation.frameMs + 400);
      }
    }
    if (letters > 100 || durationMs + letters * 100 > 25000 || specials > 1) issue(['actions', id], '행동은 100글자, 25초, 특수 효과 1개 이내여야 합니다.');
  }
  for (const [index, picture] of config.pictures.entries()) if (graphemes(picture).length > 100 || picture.split('\n').length > 8) issue(['pictures', index], '그림은 100글자와 8행 이내여야 합니다.');
  for (const [index, frame] of config.animation.frames.entries()) if (graphemes(frame).length > 16 || frame.includes('\n')) issue(['animation', 'frames', index], '프레임은 한 행 16글자 이내여야 합니다.');
});
export function validateGMConfig(value) {
  const result = gmConfigSchema.safeParse(value);
  if (!result.success) throw Object.assign(new Error(result.error.issues.map(issue => (issue.path.join('.') || '설정') + ' · ' + issue.message).join('\n')), { status: 400 });
  return result.data;
}
export const defaultGMConfig = validateGMConfig(JSON.parse(readFileSync(new URL('../config/gm.json', import.meta.url), 'utf8')));

export function createGMConfigStore(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gm_config_versions (revision INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, body TEXT NOT NULL)');
  const latest = () => db.prepare('SELECT revision, created_at, body FROM gm_config_versions ORDER BY revision DESC LIMIT 1').get();
  const add = config => {
    const body = JSON.stringify(validateGMConfig(config), null, 2) + '\n';
    const result = db.prepare('INSERT INTO gm_config_versions(created_at, body) VALUES (?, ?)').run(Date.now(), body);
    return { revision: Number(result.lastInsertRowid), config: JSON.parse(body) };
  };
  let row = latest();
  if (!row) { add(defaultGMConfig); row = latest(); }
  const parse = row => ({ revision: Number(row.revision), config: validateGMConfig(JSON.parse(row.body)) });
  return {
    current: () => parse(latest()),
    versions: () => db.prepare('SELECT revision, created_at FROM gm_config_versions ORDER BY revision DESC LIMIT 50').all(),
    save(config, expected) {
      if (Number(latest().revision) !== expected) throw Object.assign(new Error('다른 곳에서 설정이 바뀌었습니다. 다시 불러오세요.'), { status: 409 });
      return add(config);
    },
    rollback(revision, expected) {
      const old = db.prepare('SELECT revision, body FROM gm_config_versions WHERE revision=?').get(revision);
      if (!old) throw Object.assign(new Error('설정 버전을 찾을 수 없습니다.'), { status: 404 });
      return this.save(parse(old).config, expected);
    },
  };
}
