 // ======= Utility =======
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (n) => Math.random() * n;
  const randInt = (a,b) => (a + Math.floor(Math.random()*(b-a+1)));
  const lerp = (a,b,t)=>a+(b-a)*t;
  const nowMs = ()=> performance.now();

  function mulberry32(seed){
    return function(){
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    }
  }
  function daySeed(){
    const d = new Date();
    return Number(`${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`);
  }

  // ======= Storage & Share =======
  const STORAGE_KEY = 'orbflip.v1';
  function loadData(){
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { best:0, bestDaily:{}, sound:true }; } catch { return { best:0, bestDaily:{}, sound:true }; }
  }
  function saveData(data){ localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
  const data = loadData();

  async function shareScore(score){
    const text = `Мой счёт в TapRun: ${score}. Сможешь побить?`;
    const url = location.href;
    if (navigator.share){
      try { await navigator.share({ title: 'TapRun', text, url }); } catch {}
    } else {
      prompt('Скопируйте ссылку и поделитесь с друзьями:', url);
    }
  }

  // ======= Audio (lightweight WebAudio beeps) =======
  const Audio = (function(){
    let ctx = null;
    const active = new Set();
    const ensure = ()=> ctx ||= new (window.AudioContext||window.webkitAudioContext)();
    function beep(freq=440, dur=0.08, type='sine', vol=.2){
      if (!data.sound) return;
      const c = ensure();
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.value = vol; o.connect(g); g.connect(c.destination);
      o.start();
      const t = c.currentTime + dur;
      g.gain.exponentialRampToValueAtTime(0.0001, t);
      o.stop(t);
      active.add(o); o.onended = ()=> active.delete(o);
    }
    function click(){ beep(600, .05, 'triangle', .15); }
    function score(){ beep(900, .06, 'sawtooth', .12); }
    function hit(){ beep(120, .18, 'square', .25); }
    function power(){ beep(500, .12, 'sine', .2); }
    function toggle(on){ if (on) beep(700,.05,'triangle',.2); else beep(300,.05,'triangle',.2); }
    return { click, score, hit, power, toggle };
  })();

  // ======= Game =======
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let DPR = Math.max(1, Math.min(2, window.devicePixelRatio||1));

  const laneTop = 0.32; // relative positions
  const laneBottom = 0.68;
  const state = {
    running: false,
    paused: false,
    over: false,
    t: 0,
    score: 0,
    speed: 340, // px/sec base
    spawnEvery: 900, // ms
    lastSpawn: 0,
    lane: 0, // 0 top, 1 bottom
    y: 0,
    x: 0,
    r: 14,
    obstacles: [],
    rng: Math.random,
    daily: false,
    nextAdAt: 0,
  };

  function resize(){
    const { clientWidth:w, clientHeight:h } = canvas;
    canvas.width = Math.floor(w * DPR);
    canvas.height = Math.floor(h * DPR);
  }
  window.addEventListener('resize', resize);

  function reset(daily=false){
    state.running = false; state.over = false; state.paused = false; state.t = 0; state.score = 0;
    state.speed = 340; state.spawnEvery = 900; state.lastSpawn = 0; state.obstacles = [];
    state.lane = 1; state.daily = daily; state.nextAdAt = 1500; // show first ad after 1500 points
    state.rng = daily ? mulberry32(daySeed()) : Math.random;
    const w = canvas.width, h = canvas.height;
    state.x = Math.floor(w * 0.22); state.y = laneY(state.lane);
    document.getElementById('score').textContent = '0';
  }

  function laneY(l){
    const h = canvas.height; return Math.floor(h * (l===0 ? laneTop : laneBottom));
  }

  function spawnObstacle(){
    const h = canvas.height; const w = canvas.width;
    const gap = Math.floor(lerp(88, 54, clamp(state.score/3000, 0, 1))) * DPR; // smaller gap as score grows
    const height = Math.floor(lerp(22, 28, clamp(state.score/1500, 0, 1))) * DPR;
    const lane = state.rng() < 0.5 ? 0 : 1;
    const y = Math.floor(h * (lane===0? laneTop : laneBottom));
    state.obstacles.push({ x: w + 40*DPR, y: y - height/2, w: gap, h: height, lane });
  }

  function spawnPowerup(){
    // 7% chance of slow-mo powerup
    if (state.rng() < 0.07){
      const lane = state.rng()<0.5?0:1; const y = laneY(lane);
      state.obstacles.push({ x: canvas.width + 40*DPR, y: y-10*DPR, w: 12*DPR, h: 12*DPR, lane, power:true });
    }
  }

  function start(){
    reset(state.daily);
    state.running = true; hide('menu'); hide('gameover'); canvas.focus();
    loop();
  }

  function gameOver(){
    state.running = false; state.over = true;
    Audio.hit();
    const best = Math.max(data.best||0, state.score);
    data.best = best;
    if (state.daily){ data.bestDaily[daySeed()] = Math.max(data.bestDaily[daySeed()]||0, state.score); }
    saveData(data);
    document.getElementById('finalScore').textContent = String(state.score);
    document.getElementById('bestLocal').textContent = String(data.best||0);
    document.getElementById('bestDaily').textContent = String(data.bestDaily[daySeed()]||0);
    show('gameover');
  }

  function togglePause(){
    state.paused = !state.paused;
    document.getElementById('btnPause').textContent = state.paused ? '▶️' : '⏸';
  }

  function drawBg(){
    const w = canvas.width, h = canvas.height;
    // lanes
    ctx.globalAlpha = 0.2; ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(0, Math.floor(h*laneTop)-2*DPR, w, 4*DPR);
    ctx.fillRect(0, Math.floor(h*laneBottom)-2*DPR, w, 4*DPR);
    ctx.globalAlpha = 1;
  }

  function drawPlayer(){
    ctx.shadowBlur = 16*DPR; ctx.shadowColor = 'rgba(34,211,238,.5)';
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath(); ctx.arc(state.x, state.y, state.r*DPR, 0, Math.PI*2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawObstacles(dt, dx){
    const h = canvas.height; const w = canvas.width;
    ctx.fillStyle = 'rgba(226,232,240,.95)';
    ctx.strokeStyle = 'rgba(148,163,184,.45)';
    ctx.lineWidth = 2*DPR;

    for (let i=state.obstacles.length-1; i>=0; i--){
      const o = state.obstacles[i];
      o.x -= dx;
      if (o.power){
        // powerup cube
        ctx.save();
        ctx.translate(o.x + o.w/2, o.y + o.h/2);
        ctx.rotate((state.t/400) % (Math.PI*2));
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(-o.w/2, -o.h/2, o.w, o.h);
        ctx.restore();
        if (collides(o)) { // collect power
          state.speed = Math.max(220, state.speed * 0.8);
          Audio.power();
          state.obstacles.splice(i,1);
          continue;
        }
      } else {
        // obstacle rectangle
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeRect(o.x, o.y, o.w, o.h);
        if (collides(o)) { gameOver(); return; }
      }
      if (o.x + o.w < 0){ state.obstacles.splice(i,1); state.score++; if (state.score % 5 === 0) Audio.score(); }
    }
  }

  function collides(o){
    const r = state.r*DPR; const cx = state.x; const cy = state.y;
    const nearestX = clamp(cx, o.x, o.x+o.w);
    const nearestY = clamp(cy, o.y, o.y+o.h);
    const dx = cx - nearestX; const dy = cy - nearestY;
    return (dx*dx + dy*dy) < r*r;
  }

  function maybeSpawn(t){
    if (t - state.lastSpawn > state.spawnEvery){
      state.lastSpawn = t;
      spawnObstacle();
      spawnPowerup();
      // ramp difficulty
      state.speed = Math.min(720, state.speed + 2.8);
      state.spawnEvery = Math.max(420, state.spawnEvery - 6);
    }
  }

  let lastTime = 0;
  function loop(t=nowMs()){
    if (!state.running) return;
    if (state.paused){ requestAnimationFrame(loop); return; }

    if (!lastTime) lastTime = t;
    const dt = Math.min(34, t - lastTime); // clamp to avoid big jumps
    lastTime = t; state.t = t;

    // interstitial trigger (placeholder)
    if (state.score >= state.nextAdAt){
      state.nextAdAt += 1500; // every N points
      showInterstitial();
    }

    maybeSpawn(t);

    const dx = (state.speed * dt/1000) * DPR;

    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawBg();
    drawObstacles(dt, dx);
    if (state.over) return; // collision may end the game mid-frame
    drawPlayer();

    document.getElementById('score').textContent = String(state.score);

    requestAnimationFrame(loop);
  }

  function flipLane(){
    if (!state.running) return;
    state.lane = state.lane ? 0 : 1;
    state.y = laneY(state.lane);
    Audio.click();
    // tiny screen shake
    canvas.style.transform = 'translateY(1px)';
    setTimeout(()=> canvas.style.transform = '', 40);
    if (navigator.vibrate) navigator.vibrate(10);
  }

  // ======= Ads (placeholders) =======
  let adTimer = null;
  function showInterstitial(){
    // Integrate your real ad SDK here (AdMob via wrapper/AdInPlay/Playwire/etc.)
    // For demo we just pause and show overlay
    state.paused = true;
    const el = document.getElementById('interstitial');
    el.style.display = 'grid';
    let s = 5;
    el.querySelector('h3').textContent = `Пауза на ${s} секунд…`;
    clearInterval(adTimer);
    adTimer = setInterval(()=>{
      s--; el.querySelector('h3').textContent = `Пауза на ${s} секунд…`;
      if (s<=0){ hideInterstitial(); }
    }, 1000);
  }
  function hideInterstitial(){
    clearInterval(adTimer);
    document.getElementById('interstitial').style.display = 'none';
    if (!state.over) state.paused = false;
  }

  // ======= UI =======
  const $ = (id)=> document.getElementById(id);
  function show(id){ $(id).classList.remove('hidden'); }
  function hide(id){ $(id).classList.add('hidden'); }

  function initUI(){
    $('btnStart').onclick = ()=>{ state.daily = false; start(); }
    $('btnDaily').onclick = ()=>{ state.daily = true; start(); }
    $('btnRestart').onclick = ()=> start();
    $('btnHelp').onclick = ()=> alert('Тап/клик или Space — переключить дорожку. Уклоняйся от блоков, собирай зелёные кубы, чтобы замедлить время.');
    $('btnShare').onclick = ()=> shareScore(data.best||0);
    $('btnShare2').onclick = ()=> shareScore(state.score||0);
    $('btnReset').onclick = ()=>{ if (confirm('Сбросить локальные рекорды?')){ localStorage.removeItem(STORAGE_KEY); location.reload(); } };
    $('btnPause').onclick = togglePause;
    $('btnSound').onclick = ()=>{ data.sound = !data.sound; saveData(data); $('btnSound').textContent = data.sound ? '🔈' : '🔇'; Audio.toggle(data.sound); };
    $('btnSkipAd').onclick = hideInterstitial;

    // show bests
    $('bestLocal').textContent = String(data.best||0);
    $('bestDaily').textContent = String(data.bestDaily[daySeed()]||0);
    $('dailySeed').textContent = String(daySeed());

    // input
    canvas.addEventListener('pointerdown', (e)=>{ e.preventDefault(); flipLane(); });
    window.addEventListener('keydown', (e)=>{
      if (e.code==='Space'){ e.preventDefault(); flipLane(); }
      if (e.key==='p' || e.key==='P'){ togglePause(); }
      if (e.key==='m' || e.key==='M'){ $('btnSound').click(); }
    });

    // pause when hidden
    document.addEventListener('visibilitychange', ()=>{ if (document.hidden) state.paused = true; });

    // keep canvas focused for keyboard
    canvas.addEventListener('blur', ()=> canvas.focus());

    resize(); reset(false); // initial layout
  }

  // DPR resize on mount
  new ResizeObserver(resize).observe(document.getElementById('wrap'));
  initUI();