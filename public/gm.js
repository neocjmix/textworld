import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { scavengerPanel } from './gm-scavenger.js';

const $ = id => document.getElementById(id);
let key = '', pending = false, revision = 0, editor, appliedText = '';
let timer, pollId=0;
const calls=scavengerPanel(request,poll);
async function request(command, extra = {}, stateOnly = false) {
  const response = await fetch('/api/gm' + (stateOnly ? '?state=1' : ''), {
    method: command ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + key, ...(command ? { 'Content-Type': 'application/json' } : {}) },
    ...(command ? { body: JSON.stringify({ command, ...extra }) } : {}),
  });
  const data = await response.json();
  if (response.status===404) throw new Error('운영자 키를 확인해 주세요.');
  if (!response.ok) throw new Error(data.error || '연결할 수 없습니다.');
  return data;
}
const formatted = value => JSON.stringify(value, null, 2) + '\n';
function showRevision() {
  if (!editor) return;
  $('revision').textContent = `적용 버전 ${revision} · ${editor.state.doc.toString() === appliedText ? '적용된 설정과 같음' : '편집 중인 초안'}`;
}
function setDocument(value) {
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
}
// CodeMirror accepts text transactions; never delegate rich-only transfers to contenteditable.
for (const type of ['drop','paste']) $('editor').addEventListener(type, event => {
  event.preventDefault(); event.stopPropagation();
  const data = event.clipboardData || event.dataTransfer;
  if (!editor || !data?.types.includes('text/plain')) return;
  const text = data.getData('text/plain');
  if (text) editor.dispatch(editor.state.replaceSelection(text));
}, true);
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());
function render(state) {
  $('activity').textContent = state.online ? (state.creature ? state.activity+' · '+state.creature.visibleCells+'칸' : state.activity) : '접속 중';
  $('position').textContent = state.cursor ? `${state.name} · ${state.cursor.x}, ${state.cursor.y}` : '';
  $('mode').textContent = state.mode === 'auto' ? '자동 활동 중' : '직접 조종 중';
  if (state.cursor) $('visit').href = `/#x=${state.cursor.x}&y=${state.cursor.y}`;
  const select = $('action'), selected = select.value;
  select.replaceChildren(...state.actions.map(action => new Option(action.label, action.id)));
  if (state.actions.some(action => action.id === selected)) select.value = selected;
  const designs=$('design'), previous=designs.value;
  designs.replaceChildren(...state.creatures.map(id=>new Option(id,id)));
  if(state.creatures.includes(previous))designs.value=previous;
  const o=state.observation;
  const labels={running:'진행 중',finished:'완료',blocked:'제한으로 중단',cancelled:'중단'};
  $('observation').textContent=o ? [labels[o.state],o.completed+'/'+o.total,o.current,o.sampled ? '시간 단축 '+o.sampled+'개' : '',o.error].filter(Boolean).join(' · ') : '';
  if($('due').parentElement.open) $('due').replaceChildren(...state.events.map(e=>{
    const li=document.createElement('li');
    li.textContent=e.action+' · '+new Date(e.dueAt).toLocaleTimeString()+' · '+e.condition+(e.matches?'':' (조건 대기)');
    return li;
  }));
  if (state.revision !== revision && revision) $('message').textContent = '적용된 설정이 다른 곳에서 변경되었습니다. 다시 열어 주세요.';
}
function load(state) {
  revision = state.revision;
  appliedText = formatted(state.config);
  setDocument(appliedText);
  $('versions').replaceChildren(...state.versions.map(item =>
    new Option(`버전 ${item.revision} · ${new Date(item.created_at).toLocaleString()}`, item.revision)));
  render(state);
  showRevision();
}
function draft() {
  try { return JSON.parse(editor.state.doc.toString()); }
  catch (error) { throw new Error('JSON 문법 오류 · ' + error.message); }
}
async function run(command, extra) {
  if (pending && command !== 'cancel') return;
  if (command !== 'cancel') pending = true;
  $('message').textContent = '';
  try {
    const state = await request(command, extra);
    if (state.config) load(state); else if (state.actions) render(state);
    return state;
  } catch (error) { $('message').textContent = error.message; }
  finally { if (command !== 'cancel') pending = false; }
}
$('key').onkeydown=event=>{if (event.key==='Enter' && !event.isComposing) $('connect').click();};
$('connect').onclick = async () => {
  $('connect').disabled=true;
  key = $('key').value.trim(); $('message').textContent = '';
  try {
    const state = await request();
    editor = new EditorView({ parent: $('editor'), state: EditorState.create({ doc: '', extensions: [
      lineNumbers(), history(), keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      json(), syntaxHighlighting(defaultHighlightStyle), highlightActiveLine(),
      EditorView.lineWrapping, EditorView.updateListener.of(update => { if (update.docChanged) showRevision(); }),
    ] }) });
    load(state); $('key').value = ''; $('login').hidden = true; $('panel').hidden = false;
    calls.update(state.scavenger,calls.version);
    timer=setTimeout(poll,1000);
  } catch (error) { key = ''; $('message').textContent = error.message || '운영자 키를 확인해 주세요.'; }
  finally { $('connect').disabled=false; }
};
document.querySelectorAll('[data-command]').forEach(button => button.onclick = () => run(button.dataset.command));
document.querySelectorAll('[data-move]').forEach(button => button.onclick = () => {
  const [dx, dy] = button.dataset.move.split(',').map(Number); run('move', { dx, dy });
});
$('say').onclick = () => run('type', { text: $('text').value });
$('preview').onclick = () => run('preview', { action: $('action').value });
$('spawn').onclick = () => run('preview',{design:$('design').value});
$('observe-all').onclick = () => run('observe');
$('observe-one').onclick = () => run('observe',{action:$('action').value,count:Number($('repeats').value),gapMs:Number($('gap').value)});
$('validate').onclick = async () => {
  try { const result = await run('validate', { config: draft() }); if (result?.valid) $('message').textContent = '문법과 설정이 유효합니다.'; }
  catch (error) { $('message').textContent = error.message; }
};
$('format').onclick = () => { try { setDocument(formatted(draft())); } catch (error) { $('message').textContent = error.message; } };
$('apply').onclick = async () => {
  try { const state = await run('apply', { config: draft(), revision }); if (state) $('message').textContent = '설정을 적용했습니다.'; }
  catch (error) { $('message').textContent = error.message; }
};
$('reload').onclick = async () => {
  const original=editor.state.doc;
  try {
    const state=await request();
    if (editor.state.doc!==original) return;
    load(state);
    $('message').textContent = '적용된 설정을 열었습니다.';
  }
  catch (error) { $('message').textContent = error.message; }
};
$('rollback').onclick = async () => {
  const state = await run('rollback', { revision, version: Number($('versions').value) });
  if (state) $('message').textContent = '선택한 버전을 새 버전으로 복원했습니다.';
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([editor.state.doc.toString()], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'literally-gm.json'; link.click(); URL.revokeObjectURL(url);
};
$('import').onchange = async event => {
  const file = event.target.files[0];
  if (file && file.size <= 60000) setDocument(await file.text());
  else if (file) $('message').textContent = '파일은 60KB 이하여야 합니다.';
  event.target.value = '';
};
async function poll() {
  if (!key || !editor) return;
  clearTimeout(timer);
  const id=++pollId,at=calls.version;
  let delay = 5000;
  try {
    const state=await request(null,{},true);
    if(id!==pollId)return;
    calls.update(state.scavenger,at);
    if ($('message').textContent==='연결을 확인해 주세요.') $('message').textContent='';
    render(state);
    if (calls.observing || state.busy || state.observation?.state==='running') delay=800;
  } catch { if(id===pollId)$('message').textContent='연결을 확인해 주세요.'; }
  if(id===pollId)timer=setTimeout(poll,delay);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
