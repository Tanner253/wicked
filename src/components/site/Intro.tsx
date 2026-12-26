import { BAGHOLDER } from './Bagholder'
import './intro.css'

/** The pictures wait for the script below, so a visit without the opening never downloads them. */
const SCENE = `
<div class="cam"><div class="shake">
  <div class="road"><svg viewBox="0 0 1700 640" preserveAspectRatio="none"><path d="M175 19.1L1700 461.4V640H1475L3 58.5Z" fill="#9549e4"/></svg><img data-src="/brand/intro-road.webp" alt=""></div>
  <div class="stick"><img data-src="/brand/intro-stick.webp" alt=""></div>
  <img class="flame" data-src="/brand/intro-flame.webp" alt="">
  <svg class="man" viewBox="0 0 90 182"><path fill-rule="evenodd" d="${BAGHOLDER}"/></svg>
</div></div>
<p class="line got">got<br>wicked?</p>
<div class="burst"></div>
<div class="flood"></div>
<p class="line paid">get paid.</p>`

/**
 * Runs as the page is read, before anything is painted, so the site never
 * flashes up first. It plays on every load of the home page and on the first
 * page of a visit; not for somebody who asked for less motion, not when going
 * back to a page, not over the game, which opens with a cover of its own, and
 * not on somebody's stream.
 * A tap, a key or a scroll ends it.
 */
const START = `(function(d,w){
var i=d.getElementById('intro');if(!i||/^\\/(run|overlay|wrapped)(\\/|$)/.test(w.location.pathname))return;
var seen=false;try{seen=sessionStorage.getItem('intro')==='1';sessionStorage.setItem('intro','1')}catch(e){}
var nav=(performance.getEntriesByType&&performance.getEntriesByType('navigation')[0])||{};
if(w.matchMedia('(prefers-reduced-motion: reduce)').matches||nav.type==='back_forward'||d.visibilityState==='hidden'||(seen&&w.location.pathname!=='/'))return;
var over=false,on=['pointerdown','keydown','wheel','touchmove'];
function end(){if(over)return;over=true;on.forEach(function(e){w.removeEventListener(e,skip,true)});i.className='';i.textContent=''}
function skip(e){if(over)return;if(e.type==='pointerdown'){var stop=function(c){c.preventDefault();c.stopPropagation()};w.addEventListener('click',stop,true);setTimeout(function(){w.removeEventListener('click',stop,true)},500)}i.classList.add('skip');setTimeout(end,170)}
i.className='on';
on.forEach(function(e){w.addEventListener(e,skip,{capture:true,passive:e!=='pointerdown'})});
i.addEventListener('animationend',function(e){if(e.target===i)end()});
var pics=[].slice.call(i.querySelectorAll('img'));
var ready=Promise.all(pics.map(function(p){p.src=p.getAttribute('data-src');return p.decode()}));
var late=new Promise(function(_,no){setTimeout(no,1800)});
Promise.race([ready,late]).then(function(){if(!over)i.classList.add('play')},end);
setTimeout(end,7000);
})(document,window)`

/** A fullscreen opening over the page, which loads underneath it as usual. */
export function Intro() {
  return (
    <>
      <div id="intro" aria-hidden suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SCENE }} />
      <script dangerouslySetInnerHTML={{ __html: START }} />
    </>
  )
}
