// Compare different shapes of the same three visits, in an empty local world.
// All replies and addresses are supplied, even when no opening is offered.
// This measures whether a reader can see an answer, never intent to respond.
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {context,arrive,write,go,errors,close} from '../tests/meeting-fixture.mjs';

const pairs=[
  ['먼지','눈이야?'], ['어제 뭐했어','자전거 탔어'],
  ['월급날| ','벌써?'], ['곧 출발| ','나도 갈게'],
  ['오늘 엄청 춥다','응'], ['어디야?| ','집'],
  ['안녕','안녕?'], ['눈 온다','진짜…'],
  ['시험 끝','와!'], ['잠 온다','자!'],
  ['멀리 갔어?','응'], ['난 가을','난 겨울'],
];
const dot=p=>p.locator('.reply-dot:not([hidden])').count();
let trials=0,offers=0,returns=0,continuations=0;
try {
  for (const [i,[words,reply]] of pairs.entries()) {
    const x=300+i*240,y=399;
    const a=await context('단추',7),b=await context('눈',5);
    const first=await arrive(a,x,y),second=await arrive(b,x+9,y+5);
    for (const part of words.split('|')) await write(first,part);
    await first.waitForTimeout(2630);
    const offered=await dot(second);
    await first.close();
    await go(second,x,y+1);
    await write(second,reply);
    await second.waitForTimeout(1300);
    await second.close();
    const back=await arrive(a,x+6,y+4);
    await back.waitForTimeout(1200);
    const unseen=await back.evaluate(()=>textworld.inspect().discovery.traces.some(m=>m.unseen && !m.edge));
    const next=await dot(back);
    if (process.env.SHOTS) {
      await mkdir(process.env.SHOTS,{recursive:true});
      await back.screenshot({path:resolve(process.env.SHOTS,'reply-'+i+'.png'),scale:'css'});
    }
    trials++;offers+=offered;returns+=Number(unseen);continuations+=next;
    console.log(i,words,reply,offered,Number(unseen),next);
    await a.close();
    await b.close();
  }
  if (errors.length) throw errors[0];
  console.log({trials,offers,returns,continuations});
} finally {await close();}
