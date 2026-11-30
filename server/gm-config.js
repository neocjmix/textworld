import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';
import { graphemes, graphemeWidth } from '../shared/world.js';

const integer = (min, max) => z.number().int().min(min).max(max);
const identifier = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const duration = (min, max) => z.tuple([integer(min, max), integer(min, max)])
  .refine(([a, b]) => a <= b, '최솟값은 최댓값 이하여야 합니다.');
const text = z.string().min(1).max(256).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), '제어 문자는 사용할 수 없습니다.');
const row = z
  .string()
  .max(512)
  .refine(
    (line) => !/[\u0000-\u001f\u007f]/u.test(line) && graphemes(line).reduce((n, c) => n + graphemeWidth(c), 0) <= 64,
    '한 행은 탭·줄바꿈·ASCII 제어 문자 없이 64칸 이내입니다.'
  );
const frame = z
  .object({ rows: z.array(row).min(1).max(17), anchor: z.tuple([integer(0, 23), integer(0, 7)]) })
  .strict();
const frames = z.array(frame).min(1).max(12);
const stepVector = z.tuple([integer(-8, 8), integer(-8, 8)]);
const trailGlyph = z.string().refine(value =>
  value.isWellFormed() && Buffer.byteLength(value) <= 2048 &&
  !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value) && graphemes(value).length === 1,
  '흔적 하나에는 제어 문자나 줄바꿈 없이 월드 글자 한 묶음만 넣으세요.'
).describe('One Unicode grapheme occupying one or two world cells; up to 2048 UTF-8 bytes. No controls or line breaks.');
const every = z.union([integer(1, 100), duration(1, 100)])
  .describe('Actual moves per mark: integer 1–100 or inclusive [min,max]. Draw again after each placed mark.');
const trail = z.union([
  z.object({ text: trailGlyph, every }).strict(),
  z.object({
    characters: z.array(trailGlyph).min(1).max(32),
    selection: z.enum(['random', 'sequence', 'pingpong']),
    every
  }).strict()
]).nullable();
const creature = z
  .object({
    label: text,
    frames,
    facings: z
      .object({
        east: frames.optional(),
        west: frames.optional(),
        north: frames.optional(),
        south: frames.optional()
      })
      .strict()
      .optional(),
    frameMs: integer(200, 10000),
    repeat: z.enum(['loop', 'pingpong', 'hold']),
    moveMs: integer(300, 60000),
    path: z.array(stepVector).min(1).max(24),
    lifeMs: integer(500, 90000),
    spaces: z.enum(['transparent', 'ink']),
    trail,
    ending: z.enum(['erase', 'weather'])
  })
  .strict()
  .superRefine((design, ctx) => {
    for (const f of [...design.frames, ...Object.values(design.facings || {}).flat()]) {
      const cells = f.rows.flatMap((line) => graphemes(line)).filter((c) => design.spaces === 'ink' || c !== ' ');
      if (cells.reduce((n, c) => n + graphemeWidth(c), 0) > 64)
        ctx.addIssue({ code: 'custom', message: '각 도안은 최대 64칸이 필요합니다.' });
    }
  });
const actionStep = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move'), dx: integer(-8, 8), dy: integer(-8, 8), rotate: z.boolean().optional() }).strict()
    .refine(step => step.dx !== 0 || step.dy !== 0, '이동 거리는 0일 수 없습니다.'),
  z.object({ type: z.literal('turn') }).strict(),
  z.object({ type: z.literal('wait'), ms: duration(0, 5000) }).strict(),
  z.object({ type: z.literal('jump') }).strict(),
  z.object({ type: z.literal('type'), text }).strict(),
  z.object({ type: z.literal('choose'), list: identifier }).strict(),
  z.object({ type: z.literal('special'), name: z.enum(['picture', 'creature']), design:identifier.optional() }).strict(),
]);
export const gmConfigSchema = z.object({
  version: z.literal(2),
  identity: z.object({ id: identifier, name: z.string().min(1).max(24).regex(/^[^\u0000-\u001f\u007f]+$/u) }).strict(),
  rhythm: z.object({ stepPauseMs: duration(250, 5000), idlePollMs: duration(250, 5000), nearbyCells: integer(1, 16) }).strict(),
  states: z.array(z.object({
    id: identifier, label: text, weight: integer(1, 100), durationMs: duration(2000, 120000),
    actions: z.array(identifier).min(1).max(20),
  }).strict()).min(1).max(12),
  events: z.array(z.object({
    action: identifier, intervalMs: duration(1000, 86400000), condition: z.enum(['always', 'near', 'empty', 'text']),
  }).strict()).max(20),
  phrases: z.record(identifier, z.array(text).min(1).max(100)),
  pictures: z.array(text).min(1).max(20),
  creatures: z.record(identifier, creature),
  actions: z.record(identifier, z.object({ label: text, cooldownMs: integer(0, 86400000), sequence: z.array(actionStep).min(1).max(16) }).strict()),
}).strict().superRefine((config, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: 'custom', path, message });
  if (Object.keys(config.actions).length > 60 || Object.keys(config.phrases).length > 30) issue([], '행동은 최대 60개, 문구 목록은 최대 30개입니다.');
  if (new Set(config.states.map(state => state.id)).size !== config.states.length) issue(['states'], '상태 id가 중복되었습니다.');
  for (const [index, state] of config.states.entries()) {
    for (const id of state.actions) {
      const action = Object.hasOwn(config.actions,id) && config.actions[id];
      if (!action) issue(['states', index, 'actions'], '정의되지 않은 행동 ' + id);
      else if (action.sequence.some(step => ['choose', 'type', 'special'].includes(step.type))) issue(['states', index, 'actions'], '생활 상태에는 글쓰기나 특수 행동을 넣을 수 없습니다. 이벤트를 사용하세요.');
    }
  }
  if (new Set(config.events.map(event => event.action)).size !== config.events.length) issue(['events'], '사건의 행동 id가 중복되었습니다.');
  if (Object.keys(config.creatures).length > 20) issue(['creatures'],'생명체는 최대 20종입니다.');
  for (const [index, event] of config.events.entries()) {
    if (!Object.hasOwn(config.actions,event.action)) issue(['events', index, 'action'], '정의되지 않은 행동 ' + event.action);
  }
  for (const [id, action] of Object.entries(config.actions)) {
    let durationMs = 0, letters = 0, specials = 0;
    for (const step of action.sequence) {
      if (step.type === 'wait') durationMs += step.ms[1];
      if (step.type === 'jump') durationMs += 480;
      if (step.type === 'move') durationMs += Math.ceil(Math.hypot(step.dx, step.dy) * 1000 / 160);
      if (step.type === 'type') letters += graphemes(step.text).length;
      if (step.type === 'choose') {
        if (!Object.hasOwn(config.phrases,step.list)) issue(['actions', id, 'sequence'], '없는 문구 목록 ' + step.list);
        else letters += Math.max(...config.phrases[step.list].map(value => graphemes(value).length));
      }
      if (step.type === 'special') {
        specials++;
        if (step.name === 'creature' && !Object.hasOwn(config.creatures,step.design ?? '')) issue(['actions',id],'생명체 도안을 지정하세요.');
        if (step.name === 'picture' && step.design) issue(['actions',id],'그림에는 생명체 id를 지정할 수 없습니다.');
      }
    }
    if (letters > 100 || durationMs + letters * 100 > 25000 || specials > 1) issue(['actions', id], '행동은 100글자, 25초, 특수 효과 1개 이내여야 합니다.');
  }
  for (const [index, picture] of config.pictures.entries()) if (graphemes(picture).length > 100 || picture.split('\n').length > 8) issue(['pictures', index], '그림은 100글자와 8행 이내여야 합니다.');
});
const bundled = JSON.parse(readFileSync(new URL('../config/gm.json', import.meta.url), 'utf8'));
function upgrade(value) {
  if (value?.version !== 1 || !value.animation) return value;
  const { animation, ...next } = structuredClone(value);
  next.version = 2;
  delete next.rhythm.specialCooldownMs;
  next.creatures = {
    ...bundled.creatures,
    legacy: {
      label: '기존 생명체',
      frames: animation.frames.map((line) => ({
        rows: line.replace(/\r/g, '\n').replace(/\t/g, '    ').split('\n'),
        anchor: [0, 0]
      })),
      repeat: 'loop',
      frameMs: animation.frameMs,
      moveMs: Math.max(300, animation.frameMs),
      path: [[animation.advance, 0]],
      lifeMs: Math.max(30000, animation.frames.length * animation.frameMs),
      spaces: 'ink',
      trail: animation.trail === '\r' ? null : { text: animation.trail === '\t' ? ' ' : animation.trail, every: 1 },
      ending: 'erase'
    }
  };
  for (const action of Object.values(next.actions))
    for (const step of action.sequence)
      if (step.type === 'special' && step.name === 'creature') step.design = 'legacy';
  return next;
}
export function validateGMConfig(input) {
  let value;
  try { value=upgrade(input); } catch { throw Object.assign(new Error('기존 GM 설정 형식을 확인하세요.'),{status:400}); }
  const result = gmConfigSchema.safeParse(value);
  if (!result.success) throw Object.assign(new Error(result.error.issues.map(issue => (issue.path.join('.') || '설정') + ' · ' + issue.message).join('\n')), { status: 400 });
  return result.data;
}
export const defaultGMConfig = validateGMConfig(bundled);

// Some pre-palette revisions admitted C1 controls or an unpaired surrogate as a
// one-column mark. Read those revisions without emitting the invalid mark or
// modifying the author's stored JSON. New edits always use the strict schema.
function readStoredConfig(body) {
  const value = upgrade(JSON.parse(body));
  for (const design of Object.values(value.creatures)) {
    if (design.trail?.text !== undefined && !trailGlyph.safeParse(design.trail.text).success)
      design.trail = null;
  }
  return validateGMConfig(value);
}

export function createGMConfigStore(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gm_config_versions (revision INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, body TEXT NOT NULL)');
  const latest = () => db.prepare('SELECT revision, created_at, body FROM gm_config_versions ORDER BY revision DESC LIMIT 1').get();
  const add = config => {
    const body = JSON.stringify(validateGMConfig(config), null, 2) + '\n';
    const result = db.prepare('INSERT INTO gm_config_versions(created_at, body) VALUES (?, ?)').run(Date.now(), body);
    return { revision: Number(result.lastInsertRowid), config: JSON.parse(body) };
  };
  const row = latest();
  if (!row) add(defaultGMConfig);
  else if (JSON.parse(row.body).version === 1) {
    // A single atomic insert pins the converted configuration across future releases.
    // Keep the original revision so an operator can still select it for rollback.
    add(readStoredConfig(row.body));
  }
  const parse = row => ({ revision: Number(row.revision), config: readStoredConfig(row.body) });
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
