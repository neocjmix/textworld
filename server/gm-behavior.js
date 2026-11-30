export const GM_NAME = '잔광';

const routes = [
  { activity: '한 방향으로 흐르는 중', steps: [[2, 0, 550], [3, 0, 750], [2, 0]] },
  { activity: '비스듬히 휘어 도는 중', steps: [[2, 0, 480], [2, 1, 600], [1, 2, 640], [0, 2]] },
  { activity: '지나온 길을 되짚는 중', steps: [[2, 0, 440], [3, 0, 1500], [-2, 0]] },
  { activity: '작은 궤도를 도는 중', steps: [[2, 1, 650], [-1, 2, 600], [-2, -1, 650], [1, -2]] },
];
const sayings = [
  '저녁이 접힌 자리에 한 줄이 남았다.', '달이 기울자 여백도 한 칸 옮겨 갔다.',
  '이곳에서는 빛이 한 박자 늦게 온다.', '사라진 별의 자리가 아직 밝다.',
  '다시 지나가니 다른 행이었다.', '수평선 아래에도 얇은 여백이 있다.',
];
const greetings = ['두 그림자가 잠시 포개졌다.', '그쪽에서도 이 별이 보이나요?', '잠깐, 같은 빛을 보았군요.'];
const marks = ['☾', '∴', '⋮', '∘', '·'];
const charts = [
  ['    .', '  . | .', '----+----', '    |', '    .'].join('\n'),
  [' .     .', '  \\   /', '   \\ /', '    +---.'].join('\n'),
  ['  .--.', ' ( +  )', "  '--'"].join('\n'),
];

// An encounter uses its own interval in the lottery, even in a crowd.
export function drawGMBehavior(roll, specialReady) {
  if (roll < 0.80) return 'wander';
  if (roll < 0.88) return 'encounter';
  if (roll < 0.94) return 'say';
  if (roll < 0.97) return 'mark';
  if (roll < 0.99) return 'echo';
  if (!specialReady) return 'wander';
  return roll < 0.995 ? 'art' : 'creature';
}

export function createGMRepertoire(random) {
  const previous = new Map();
  function pick(items) {
    const choices = items.filter(item => item !== previous.get(items));
    const item = choices[Math.floor(random() * choices.length)];
    previous.set(items, item);
    return item;
  }
  return {
    walk() {
      const route = pick(routes);
      const [forwardX, forwardY] = [[1, 0], [0, 1], [-1, 0], [0, -1]][Math.floor(random() * 4)];
      const actions = [];
      for (const [forward, side, pause] of route.steps) {
        actions.push({ type: 'move', dx: forward * forwardX - side * forwardY, dy: forward * forwardY + side * forwardX });
        if (pause) actions.push({ type: 'wait', ms: Math.round(pause * (0.85 + random() * 0.3)) });
      }
      return { activity: route.activity, actions };
    },
    saying: () => pick(sayings),
    greeting: () => pick(greetings),
    mark: () => pick(marks),
    chart: () => pick(charts),
    echo() {
      const signal = pick(marks);
      return [{ type: 'type', text: signal }, { type: 'move', dx: random() < 0.5 ? -3 : 3, dy: 2 },
        { type: 'wait', ms: 1100 }, { type: 'type', text: signal }];
    },
  };
}
