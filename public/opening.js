// The period in the wordmark has the same colour as the reader's ink.
// Once the map can be used it lands on the actual caret. Never hold the
// map behind a loading animation for input, GPS or a failed connection.
export function openPaper(intro,cursor,preferredInk) {
  const none={ready(){},color(){}};
  try {
    if(sessionStorage.getItem('textworld-intro-seen'))return none;
    sessionStorage.setItem('textworld-intro-seen','1');
  } catch {return none;}
  const mark=intro.querySelector('.wordmark'), period=mark.querySelector('.me');
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const start=performance.now();
  let timer,end,arrival,leaving=false;
  intro.hidden=false;
  function color(ink) {
    if (!intro.hidden && ink) mark.style.setProperty('--me',ink);
  }
  color(preferredInk);
  function finish() {
    clearTimeout(timer); clearTimeout(end);
    arrival?.cancel();
    intro.hidden=true;
    for (const type of ['pointerdown','wheel','keydown','beforeinput','compositionstart']) removeEventListener(type,interrupt,true);
  }
  function reveal(quick=false) {
    if (intro.hidden || leaving) return;
    leaving=true;
    clearTimeout(timer);
    const duration=quick?170:still.matches?0:440;
    if (!duration || !intro.animate) return finish();
    end=setTimeout(finish,duration+140);
    if (!quick && !cursor.hidden) {
      const a=period.getBoundingClientRect(), b=cursor.getBoundingClientRect();
      const dx=b.x+b.width/2-a.x-a.width/2, dy=b.y+b.height/2-a.y-a.height/2;
      if (a.width && b.width && b.height && Math.hypot(dx,dy)<innerWidth) {
        intro.dataset.handoff='';
        arrival=cursor.animate([{opacity:0},{opacity:0,offset:.5},{opacity:1,offset:.83},{opacity:1}],{duration});
        const destination='translate('+dx+'px,'+dy+'px) scale('+(b.width/a.width)+','+(b.height/a.height)+')';
        period.animate([
          {transform:'translate(0,0) scale(1,1)',borderRadius:'50%'},
          {transform:'translate('+dx*.54+'px,'+(dy*.54-13)+'px) scale(1,1)',offset:.46,borderRadius:'50%'},
          {transform:destination,borderRadius:'4%',boxShadow:'none',background:getComputedStyle(cursor).getPropertyValue('--cursor-fill')},
        ],{duration:duration*.90,easing:'cubic-bezier(.38,.06,.18,1)',fill:'forwards'});
      }
    }
    const fade=intro.animate([{opacity:1},{opacity:0}],{duration,easing:quick?'ease-out':'ease-in-out',fill:'forwards'});
    fade.onfinish=finish;
  }
  function interrupt(e) {
    // Any actual typing clears the paper synchronously, including IME preedit.
    if(e.type==='pointerdown' || e.type==='wheel') reveal(true);
    else finish();
  }
  for (const type of ['pointerdown','wheel','keydown','beforeinput','compositionstart']) addEventListener(type,interrupt,{capture:true,passive:true});
  timer=setTimeout(()=>reveal(true),3000);
  return {color,ready() {
    if (intro.hidden || leaving) return;
    clearTimeout(timer);
    timer=setTimeout(()=>requestAnimationFrame(()=>reveal()),Math.max(0,(still.matches?300:780)-(performance.now()-start)));
  }};
}
