'use strict';
/* =============================================================
   용사의 여정 — game.js
   완전한 2D 탑뷰 RPG 게임

   조작키:
     이동     : W A S D
     검 공격  : J
     마법 공격: K  (MP 소모)
     상호작용 : E  (NPC 대화 / 아이템 줍기 / 표지판 읽기)
     구르기   : Space (짧은 무적)
     인벤토리 : I
     일시정지 : Escape
   ============================================================= */

// ─────────────────────────────────────────────────────────────
//  캔버스 / 컨텍스트
// ─────────────────────────────────────────────────────────────
const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');
canvas.width  = 960;
canvas.height = 640;

const GW = canvas.width;
const GH = canvas.height;
const TS = 48;   // 타일 크기

// ─────────────────────────────────────────────────────────────
//  입력
// ─────────────────────────────────────────────────────────────
const Input = (() => {
    const down = {}, pressed = {};
    const BLOCK = new Set([
        'KeyW','KeyA','KeyS','KeyD','KeyJ','KeyK','KeyE','KeyI','Space','Escape','Enter',
        'ArrowUp','ArrowDown','ArrowLeft','ArrowRight'
    ]);
    document.addEventListener('keydown', e => {
        if (BLOCK.has(e.code)) e.preventDefault();
        if (!down[e.code]) pressed[e.code] = true;
        down[e.code] = true;
    });
    document.addEventListener('keyup',  e => { down[e.code] = false; });
    document.addEventListener('click',  () => { pressed['Click'] = true; });
    return {
        isDown:      c => !!down[c],
        justPressed: c => !!pressed[c],
        clear: () => { for (const k in pressed) delete pressed[k]; }
    };
})();

// ─────────────────────────────────────────────────────────────
//  유틸
// ─────────────────────────────────────────────────────────────
const lerp    = (a,b,t)              => a + (b-a)*t;
const clamp   = (v,lo,hi)            => Math.max(lo, Math.min(hi, v));
const rnd     = (a,b)               => Math.random()*(b-a)+a;
const rndInt  = (a,b)               => Math.floor(rnd(a, b+1));
const dist    = (ax,ay,bx,by)        => Math.hypot(ax-bx, ay-by);
const rectHit = (ax,ay,aw,ah,bx,by,bw,bh) =>
                  ax < bx+bw && ax+aw > bx && ay < by+bh && ay+ah > by;

// ─────────────────────────────────────────────────────────────
//  페이드
// ─────────────────────────────────────────────────────────────
const Fade = {
    alpha: 1, dir: -1, speed: 2.5, cb: null, done: false,
    fadeIn (cb=null){ this.alpha=1; this.dir=-1; this.done=false; this.cb=cb; },
    fadeOut(cb=null){
        if(this.dir===1 && !this.done) return; // 이미 페이드아웃 중이면 무시
        this.alpha=this.alpha; // 현재 알파에서 시작 (리셋 안 함)
        this.dir= 1; this.done=false; this.cb=cb;
    },
    update(dt){
        if(this.done) return;
        this.alpha = clamp(this.alpha + this.dir*this.speed*dt, 0, 1);
        if((this.dir>0 && this.alpha>=1)||(this.dir<0 && this.alpha<=0)){
            this.done=true;
            if(this.cb){ this.cb(); this.cb=null; }
        }
    },
    draw(){
        if(this.alpha<=0) return;
        ctx.save();
        ctx.globalAlpha = this.alpha;
        ctx.fillStyle = '#000';
        ctx.fillRect(0,0,GW,GH);
        ctx.restore();
    }
};

// ─────────────────────────────────────────────────────────────
//  파티클
// ─────────────────────────────────────────────────────────────
class Particle {
    constructor(x,y,vx,vy,col,life,size){
        this.x=x; this.y=y; this.vx=vx; this.vy=vy;
        this.col=col; this.life=life; this.maxLife=life; this.size=size;
    }
    update(dt){ this.x+=this.vx*dt; this.y+=this.vy*dt; this.vy+=160*dt; this.vx*=0.97; this.life-=dt; }
    draw(cam){
        const a = Math.max(0, this.life/this.maxLife);
        const s = this.size*a;
        ctx.save(); ctx.globalAlpha=a; ctx.fillStyle=this.col;
        ctx.fillRect(this.x-cam.x-s/2, this.y-cam.y-s/2, s, s);
        ctx.restore();
    }
    get dead(){ return this.life<=0; }
}

const Particles = {
    list:[],
    emit(x,y,col,count=10,spd=180){
        for(let i=0;i<count;i++){
            const a=rnd(0,Math.PI*2), v=rnd(spd*.3,spd);
            this.list.push(new Particle(x,y,Math.cos(a)*v,Math.sin(a)*v-v*.3,col,rnd(.3,.9),rnd(4,12)));
        }
    },
    update(dt){ this.list = this.list.filter(p=>{ p.update(dt); return !p.dead; }); },
    draw(cam){ this.list.forEach(p=>p.draw(cam)); }
};

// ─────────────────────────────────────────────────────────────
//  플로팅 텍스트
// ─────────────────────────────────────────────────────────────
class FloatText {
    constructor(x,y,text,col='#fff',size=22){
        Object.assign(this,{x,y,text,col,size,life:1.4,vy:-55});
    }
    update(dt){ this.y+=this.vy*dt; this.vy*=.93; this.life-=dt; }
    draw(cam){
        const a=Math.min(1,this.life/.5);
        ctx.save(); ctx.globalAlpha=a;
        ctx.font=`bold ${this.size}px "Courier New"`;
        ctx.fillStyle=this.col; ctx.textAlign='center';
        ctx.fillText(this.text, this.x-cam.x, this.y-cam.y);
        ctx.restore(); ctx.textAlign='left';
    }
    get dead(){ return this.life<=0; }
}

const FloatTexts = {
    list:[],
    add(x,y,t,c,s){ this.list.push(new FloatText(x,y,t,c,s)); },
    update(dt){ this.list=this.list.filter(f=>{ f.update(dt); return !f.dead; }); },
    draw(cam){ this.list.forEach(f=>f.draw(cam)); }
};

// ─────────────────────────────────────────────────────────────
//  대화 시스템
// ─────────────────────────────────────────────────────────────
const Dialogue = {
    active:false, speaker:'', lines:[], idx:0,
    charIdx:0, charTimer:0, speed:38, cb:null,

    start(speaker, lines, cb=null){
        this.active=true; this.speaker=speaker;
        this.lines=Array.isArray(lines)?lines:[lines];
        this.idx=0; this.charIdx=0; this.charTimer=0; this.cb=cb;
        Game.state='dialogue';
    },
    advance(){
        if(this.charIdx < this.lines[this.idx].length){
            this.charIdx = this.lines[this.idx].length; return;
        }
        this.idx++;
        if(this.idx>=this.lines.length){
            this.active=false;
            if(Game.state==='dialogue') Game.state='playing';
            if(this.cb){ this.cb(); this.cb=null; }
        } else { this.charIdx=0; this.charTimer=0; }
    },
    update(dt){
        if(!this.active||this.idx>=this.lines.length) return;
        const line=this.lines[this.idx];
        if(this.charIdx<line.length){
            this.charTimer+=this.speed*dt;
            const add=Math.floor(this.charTimer);
            this.charIdx=Math.min(this.charIdx+add, line.length);
            this.charTimer-=add;
        }
    },
    draw(){
        if(!this.active) return;
        const W=GW, px=20, boxH=175, by=GH-boxH-12;
        ctx.fillStyle='rgba(0,0,0,.55)';
        ctx.fillRect(px+5,by+5,W-px*2,boxH);
        ctx.fillStyle='rgba(8,8,30,.96)';
        ctx.fillRect(px,by,W-px*2,boxH);
        ctx.strokeStyle='#c8a000'; ctx.lineWidth=2;
        ctx.strokeRect(px,by,W-px*2,boxH);

        ctx.fillStyle='#ffd700';
        ctx.font='bold 19px "Courier New"';
        ctx.textAlign='left';
        ctx.fillText('▶ '+this.speaker, px+16, by+30);

        ctx.fillStyle='#dde'; ctx.font='16px "Courier New"';
        const text=this.lines[this.idx].substring(0,this.charIdx);
        const maxW=W-px*2-32;
        const words=text.split(' '); let ln='', ly=by+58;
        for(const w of words){
            const test=ln+w+' ';
            if(ctx.measureText(test).width>maxW && ln){
                ctx.fillText(ln.trim(),px+16,ly); ly+=23; ln=w+' ';
            } else ln=test;
        }
        ctx.fillText(ln.trim(),px+16,ly);

        if(this.charIdx>=this.lines[this.idx].length){
            if(Math.floor(Date.now()/400)%2===0){
                ctx.fillStyle='#ffd700'; ctx.font='bold 14px "Courier New"';
                ctx.textAlign='right';
                ctx.fillText('[E] 계속',px+W-px*2-10,by+boxH-10);
            }
        }
        ctx.textAlign='left';
    }
};

// ─────────────────────────────────────────────────────────────
//  인벤토리
// ─────────────────────────────────────────────────────────────
const ITEM_DEFS = {
    health_potion: { name:'체력 물약',  desc:'HP를 40 회복한다.',      icon:'🧪', color:'#f04040' },
    mana_potion:   { name:'마나 물약',  desc:'MP를 30 회복한다.',      icon:'💧', color:'#4080f0' },
    power_stone:   { name:'힘의 돌',    desc:'공격력이 영구적으로 +6 증가.', icon:'🔴', color:'#ff8800' },
    shield_shard:  { name:'방어 파편',  desc:'방어력이 영구적으로 +4 증가.', icon:'🛡',  color:'#80c0ff' },
    dungeon_key:   { name:'던전 열쇠',  desc:'봉인된 문을 열 수 있다.',  icon:'🗝',  color:'#ffd700' },
};

const Inventory = {
    items:[],
    add(type){
        const def=ITEM_DEFS[type]; if(!def) return false;
        // Instant-use items can be stored; passive items used on pickup
        if(type==='power_stone'||type==='shield_shard'){
            if(type==='power_stone'){ Player.atk+=6; }
            if(type==='shield_shard'){ Player.def+=4; }
            FloatTexts.add(Player.x, Player.y-30, def.name+' 획득!', '#ffd700', 18);
            return true;
        }
        if(this.items.length>=6){ return false; }
        this.items.push(type);
        FloatTexts.add(Player.x, Player.y-30, def.name+' 획득!', def.color, 18);
        return true;
    },
    use(idx){
        const type=this.items[idx]; if(!type) return;
        const def=ITEM_DEFS[type];
        if(type==='health_potion'){
            Player.hp=Math.min(Player.maxHp, Player.hp+40);
            FloatTexts.add(Player.x,Player.y-30,'+40 HP','#80ff80',22);
        } else if(type==='mana_potion'){
            Player.mp=Math.min(Player.maxMp, Player.mp+30);
            FloatTexts.add(Player.x,Player.y-30,'+30 MP','#80c0ff',22);
        } else if(type==='dungeon_key'){
            FloatTexts.add(Player.x,Player.y-30,'열쇠가 필요합니다','#ffd700',18);
            return;
        }
        Particles.emit(Player.x,Player.y, def.color, 12);
        this.items.splice(idx,1);
    },
    hasKey(){ return this.items.includes('dungeon_key'); },
    removeKey(){ const i=this.items.indexOf('dungeon_key'); if(i>=0) this.items.splice(i,1); },
    draw(){
        const W=460, H=320, bx=(GW-W)/2, by=(GH-H)/2;
        ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(0,0,GW,GH);
        ctx.fillStyle='rgba(5,5,25,.97)';  ctx.fillRect(bx,by,W,H);
        ctx.strokeStyle='#ffd700'; ctx.lineWidth=2; ctx.strokeRect(bx,by,W,H);

        ctx.fillStyle='#ffd700'; ctx.font='bold 20px "Courier New"';
        ctx.textAlign='center'; ctx.fillText('인벤토리  [I] 닫기', bx+W/2, by+30);

        ctx.font='14px "Courier New"';
        if(this.items.length===0){
            ctx.fillStyle='#777'; ctx.fillText('아이템 없음', bx+W/2, by+H/2);
        } else {
            this.items.forEach((type,i)=>{
                const def=ITEM_DEFS[type];
                const col=Math.floor(i/2), row=i%2;
                const ix=bx+30+col*220, iy=by+65+row*95;
                ctx.fillStyle=def.color+'33';
                ctx.fillRect(ix,iy,200,80);
                ctx.strokeStyle=def.color; ctx.lineWidth=1; ctx.strokeRect(ix,iy,200,80);
                ctx.fillStyle=def.color; ctx.textAlign='left';
                ctx.font='bold 15px "Courier New"'; ctx.fillText(def.icon+' '+def.name, ix+8, iy+22);
                ctx.fillStyle='#aaa'; ctx.font='13px "Courier New"';
                ctx.fillText(def.desc, ix+8, iy+45);
                ctx.fillStyle='#ffd700'; ctx.font='bold 12px "Courier New"';
                ctx.fillText('['+('QWERTY'[i])+'] 사용', ix+8, iy+68);
            });
        }
        // Key bindings for use
        const useKeys=['KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY'];
        useKeys.forEach((k,i)=>{ if(Input.justPressed(k)) this.use(i); });

        ctx.fillStyle='#555'; ctx.font='13px "Courier New"'; ctx.textAlign='center';
        ctx.fillText('공격력: '+Player.atk+'  방어력: '+Player.def+'  HP: '+Math.ceil(Player.hp)+'/'+Player.maxHp+'  MP: '+Math.ceil(Player.mp)+'/'+Player.maxMp, bx+W/2, by+H-15);
        ctx.textAlign='left';
    }
};

// ─────────────────────────────────────────────────────────────
//  타일 정의
// ─────────────────────────────────────────────────────────────
const T = { GRASS:0, WALL:1, WATER:2, PATH:3, FLOOR:4, DOOR:5,
            SIGN:6, STONE:7, DARK:8, RED:9, TREE:10, BRIDGE:11 };
const SOLID = new Set([T.WALL, T.WATER, T.TREE]);

function isSolid(tx,ty,tiles){
    if(!tiles||ty<0||ty>=tiles.length||tx<0||tx>=tiles[0].length) return true;
    return SOLID.has(tiles[ty][tx]);
}

// 타일 렌더러
function drawTileRect(sx,sy,col,col2=null){
    ctx.fillStyle=col; ctx.fillRect(sx,sy,TS,TS);
    if(col2){ ctx.fillStyle=col2; ctx.fillRect(sx,sy,TS,5); }
}
function tileScreenPos(tx,ty,cam){ return {sx:tx*TS-cam.x, sy:ty*TS-cam.y}; }

function drawTile(tx,ty,tile,cam,alt){
    const {sx,sy}=tileScreenPos(tx,ty,cam);
    if(sx>GW+TS||sx<-TS||sy>GH+TS||sy<-TS) return;
    switch(tile){
        case T.GRASS:   drawTileRect(sx,sy, alt?'#4a7c59':'#3d6b4a'); break;
        case T.WALL:    drawTileRect(sx,sy,'#2d2318','#4a3828'); break;
        case T.WATER:{
            const sh=Math.sin(Date.now()*.001+tx*.5)*5;
            drawTileRect(sx,sy, alt?'#2860b8':'#1e4ca0');
            ctx.fillStyle='rgba(120,200,255,.2)';
            ctx.fillRect(sx+sh,sy+TS*.4,TS-sh,8);
            break; }
        case T.PATH:    drawTileRect(sx,sy, alt?'#c9a86c':'#b8975a'); break;
        case T.FLOOR:   drawTileRect(sx,sy, alt?'#7a6245':'#6a5235'); break;
        case T.DOOR:
            drawTileRect(sx,sy,'#5a3515');
            ctx.fillStyle='#8b4513'; ctx.fillRect(sx+8,sy+8,TS-16,TS-10);
            ctx.fillStyle='#ffd700'; ctx.beginPath();
            ctx.arc(sx+TS/2,sy+TS/2,4,0,Math.PI*2); ctx.fill();
            break;
        case T.SIGN:
            drawTileRect(sx,sy,'#4a7c59');
            ctx.fillStyle='#8b6914'; ctx.fillRect(sx+10,sy+8,TS-20,TS-22);
            ctx.fillStyle='#5a4010'; ctx.fillRect(sx+TS/2-3,sy+TS-16,6,14);
            break;
        case T.STONE:   drawTileRect(sx,sy, alt?'#606060':'#505050','#707070'); break;
        case T.DARK:    drawTileRect(sx,sy, alt?'#252535':'#1e1e2e'); break;
        case T.RED:     drawTileRect(sx,sy, alt?'#5a0a0a':'#4a0808'); break;
        case T.TREE:
            drawTileRect(sx,sy,'#2a4a2a');
            ctx.fillStyle='#5a3515'; ctx.fillRect(sx+TS/2-4,sy+TS-14,8,14);
            ctx.fillStyle='#1e441e'; ctx.beginPath();
            ctx.arc(sx+TS/2,sy+18,22,0,Math.PI*2); ctx.fill();
            ctx.fillStyle='#2d6b2d'; ctx.beginPath();
            ctx.arc(sx+TS/2-5,sy+12,14,0,Math.PI*2); ctx.fill();
            ctx.beginPath(); ctx.arc(sx+TS/2+5,sy+14,13,0,Math.PI*2); ctx.fill();
            break;
        case T.BRIDGE:  drawTileRect(sx,sy,'#8b6914'); break;
        default:        drawTileRect(sx,sy,'#3d6b4a');
    }
}

// ─────────────────────────────────────────────────────────────
//  맵 데이터  (숫자 배열)
// ─────────────────────────────────────────────────────────────
// TILE 상수: 0=GRASS 1=WALL 2=WATER 3=PATH 4=FLOOR 5=DOOR 6=SIGN 7=STONE 8=DARK 9=RED 10=TREE 11=BRIDGE

/* ── 마을 (25×18) ── */
const MAP_VILLAGE = {
    name:'엘도리아 마을', theme:'village',
    w:25, h:18,
    tiles:[
        [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,0,0,1],
        [1,0,0,1,0,1,0,0,6,0,0,0,6,0,0,0,0,0,0,1,0,1,0,0,1],
        [1,0,0,5,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,5,0,0,1],
        [1,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,0,3,3,3,3,3,3,3,3,3,3,3,3,3,3,0,0,0,0,0,0,1],
        [1,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,1],
        [1,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,1],
        [1,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,1],
        [1,0,0,0,3,3,3,3,3,3,3,3,3,3,3,3,3,3,0,0,0,0,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
        [1,1,1,1,1,1,1,1,1,1,1,1,0,0,1,1,1,1,1,1,1,1,1,1,1],
    ],
    playerStart:{ x:12*TS+24, y:14*TS+24 },
    npcs:[
        { x:4*TS+24, y:4*TS+24, name:'현자 에르완',
          lines:['용사여, 드디어 왔군! 나는 현자 에르완이오.',
                 '마왕 자레스가 이 땅에 짙은 어둠을 드리우고 있소.',
                 '마을 광장의 표지판에서 조작법을 배우시오.',
                 '광장 중앙의 보물 상자를 꼭 열어보게. 여정에 도움이 될 것이오.',
                 '마을 남쪽 길로 나가면 숲이 나온다오. 조심하시오, 용사여!'] },
        { x:20*TS+24, y:4*TS+24, name:'상인 미나',
          lines:['어서오세요! 상인 미나예요.',
                 '동쪽 숲에 고블린들이 출몰하고 있대요.',
                 '아이템을 잘 챙기세요. 체력 물약은 비상시에 쓰면 좋아요!',
                 'I 키로 인벤토리를 열어 아이템을 사용하세요.'] },
    ],
    signs:[
        { tx:8, ty:4,
          lines:['◆ 이동 조작법 ◆',
                 'W - 위로 이동',
                 'A - 왼쪽 이동',
                 'S - 아래로 이동',
                 'D - 오른쪽 이동',
                 '',
                 'E - 상호작용/줍기',
                 'Space - 구르기(무적)'] },
        { tx:12, ty:4,
          lines:['◆ 전투 조작법 ◆',
                 'J - 검 공격 (범위공격)',
                 'K - 마법 공격 (MP 소모)',
                 '',
                 '◆ 기타 ◆',
                 'I - 인벤토리 열기',
                 'Escape - 일시정지',
                 '',
                 '적 근처에서 싸워보세요!'] },
    ],
    chests:[
        { tx:11, ty:10, item:'health_potion', opened:false },
    ],
    exits:[
        { tx:12, ty:17, to:'forest', toX:3*TS+24, toY:1*TS+24, label:'▼ 숲으로' },
        { tx:13, ty:17, to:'forest', toX:3*TS+24, toY:1*TS+24, label:'▼ 숲으로' },
    ]
};

/* ── 어둠의 숲 (28×22) ── */
const MAP_FOREST = {
    name:'어둠의 숲', theme:'forest',
    w:28, h:22,
    tiles:(()=>{
        // 프리셋 숲 맵 생성
        const W=28, H=22;
        const t=Array.from({length:H},()=>Array(W).fill(0));
        // 테두리
        for(let x=0;x<W;x++){ t[0][x]=T.TREE; t[H-1][x]=T.TREE; }
        for(let y=0;y<H;y++){ t[y][0]=T.TREE; t[y][W-1]=T.TREE; }
        // 나무들
        const treePts=[[2,2],[5,2],[8,2],[11,2],[16,2],[20,2],[24,2],
                       [2,5],[6,4],[13,5],[18,4],[24,5],
                       [2,8],[6,8],[24,8],
                       [2,11],[7,12],[24,11],
                       [2,14],[5,15],[10,14],[16,15],[21,14],[24,14],
                       [2,17],[7,17],[13,16],[19,17],[24,17],
                       [5,19],[12,19],[19,19]];
        treePts.forEach(([x,y])=>{ if(x<W&&y<H) t[y][x]=T.TREE; });
        // 경로
        for(let y=1;y<H-1;y++) t[y][3]=T.PATH;
        for(let x=3;x<W-1;x++) t[10][x]=T.PATH;
        for(let y=10;y<H-1;y++) t[y][W-2]=T.PATH;
        // 물
        for(let x=12;x<17;x++) t[5][x]=T.WATER;
        for(let x=13;x<16;x++) t[6][x]=T.WATER;
        t[6][12]=T.BRIDGE; t[6][16]=T.BRIDGE;
        return t;
    })(),
    playerStart:{ x:3*TS+24, y:2*TS+24 },
    enemies:[
        { type:'goblin', x:9*TS+24,  y:7*TS+24  },
        { type:'goblin', x:18*TS+24, y:4*TS+24  },
        { type:'goblin', x:22*TS+24, y:12*TS+24 },
        { type:'goblin', x:15*TS+24, y:17*TS+24 },
    ],
    items:[
        { type:'health_potion', x:14*TS+24, y:3*TS+24  },
        { type:'mana_potion',   x:8*TS+24,  y:15*TS+24 },
        { type:'power_stone',   x:21*TS+24, y:18*TS+24 },
    ],
    signs:[],
    chests:[],
    exits:[
        { tx:0,     ty:10, to:'village', toX:12*TS+24, toY:16*TS+24, label:'◀ 마을로' },
        { tx:27,  ty:10, to:'dungeon', toX:1*TS+24,  toY:10*TS+24,  label:'▶ 던전으로',
          needsKey:false },
    ]
};
// forest width alias
// (MAP_FOREST 동쪽 출구 tx는 위에서 27로 직접 설정됨)

/* ── 마왕의 던전 (26×20) ── */
const MAP_DUNGEON = {
    name:'자레스의 던전', theme:'dungeon',
    w:26, h:20,
    tiles:(()=>{
        const W=26, H=20;
        const t=Array.from({length:H},()=>Array(W).fill(T.DARK));
        // 방 1 (서)
        for(let y=2;y<10;y++) for(let x=1;x<9;x++) t[y][x]=T.FLOOR;
        // 방 2 (중앙)
        for(let y=5;y<15;y++) for(let x=9;x<18;x++) t[y][x]=T.FLOOR;
        // 방 3 (북동)
        for(let y=2;y<9;y++) for(let x=18;x<25;x++) t[y][x]=T.FLOOR;
        // 복도 (서→중)
        for(let x=8;x<10;x++) for(let y=5;y<9;y++) t[y][x]=T.FLOOR;
        // 복도 (중→동)
        for(let x=17;x<19;x++) for(let y=5;y<9;y++) t[y][x]=T.FLOOR;
        // 복도 (남, 출구)
        for(let y=14;y<H;y++) for(let x=12;x<15;x++) t[y][x]=T.FLOOR;
        // 벽 테두리
        for(let y=0;y<H;y++) for(let x=0;x<W;x++){
            if(t[y][x]===T.DARK){
                // 주변에 FLOOR가 있으면 WALL로
                let adj=false;
                for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
                    const ny=y+dy,nx=x+dx;
                    if(ny>=0&&ny<H&&nx>=0&&nx<W&&t[ny][nx]===T.FLOOR) adj=true;
                }
                if(adj) t[y][x]=T.STONE;
            }
        }
        // 열쇠 문
        t[14][13]=T.DOOR;
        return t;
    })(),
    playerStart:{ x:1*TS+24, y:5*TS+24 },
    enemies:[
        { type:'skeleton', x:5*TS+24,  y:5*TS+24  },
        { type:'skeleton', x:14*TS+24, y:8*TS+24  },
        { type:'skeleton', x:21*TS+24, y:4*TS+24  },
        { type:'dark_knight', x:12*TS+24, y:11*TS+24 },
        { type:'dark_knight', x:16*TS+24, y:11*TS+24 },
    ],
    items:[
        { type:'dungeon_key',   x:21*TS+24, y:6*TS+24  },
        { type:'shield_shard',  x:3*TS+24,  y:7*TS+24  },
        { type:'health_potion', x:11*TS+24, y:12*TS+24 },
    ],
    signs:[],
    chests:[],
    exits:[
        { tx:0, ty:5, to:'forest', toX:MAP_FOREST.w-2, toY:10, label:'◀ 숲으로' },
        { tx:13, ty:19, to:'boss', toX:7*TS+24, toY:12*TS+24, label:'▼ 보스 방', needsKey:true },
    ]
};
// forest W alias for dungeon exit
MAP_DUNGEON.exits[0].toY = 10*TS+24;

/* ── 마왕의 왕좌 (22×16) ── */
const MAP_BOSS = {
    name:'마왕 자레스의 왕좌', theme:'boss',
    w:22, h:16,
    tiles:(()=>{
        const W=22, H=16;
        const t=Array.from({length:H},()=>Array(W).fill(T.RED));
        // 아레나
        for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++) t[y][x]=T.RED;
        // 테두리 돌기둥
        const pillars=[[2,2],[W-3,2],[2,H-3],[W-3,H-3],[2,H/2|0],[W-3,H/2|0]];
        pillars.forEach(([x,y])=>{ t[y][x]=T.STONE; });
        // 테두리 벽
        for(let x=0;x<W;x++){ t[0][x]=T.STONE; t[H-1][x]=T.STONE; }
        for(let y=0;y<H;y++){ t[y][0]=T.STONE; t[y][W-1]=T.STONE; }
        return t;
    })(),
    playerStart:{ x:7*TS+24, y:12*TS+24 },
    enemies:[
        { type:'boss', x:11*TS+24, y:4*TS+24 }
    ],
    items:[],
    signs:[],
    chests:[],
    exits:[
        { tx:11, ty:14, to:'dungeon', toX:13*TS+24, toY:17*TS+24, label:'◀ 탈출', bossRequired:true }
    ]
};

const MAPS = { village:MAP_VILLAGE, forest:MAP_FOREST, dungeon:MAP_DUNGEON, boss:MAP_BOSS };

// ─────────────────────────────────────────────────────────────
//  카메라
// ─────────────────────────────────────────────────────────────
const Camera = {
    x:0, y:0,
    update(px,py,mapW,mapH){
        const tx = px - GW/2;
        const ty = py - GH/2;
        this.x = lerp(this.x, clamp(tx, 0, mapW*TS - GW), 0.1);
        this.y = lerp(this.y, clamp(ty, 0, mapH*TS - GH), 0.1);
    }
};

// ─────────────────────────────────────────────────────────────
//  플레이어
// ─────────────────────────────────────────────────────────────
const Player = {
    x:0, y:0,
    w:34, h:34,
    speed:200,
    hp:100, maxHp:100,
    mp:60,  maxMp:60,
    mpRegen:4,   // MP/sec
    atk:12, def:3,
    dir:0,   // 0=down 1=up 2=left 3=right
    // 공격
    atkTimer:0, atkCooldown:0.35,
    atkActive:false, atkBox:{x:0,y:0,w:0,h:0},
    // 마법
    magicTimer:0, magicCooldown:0.6,
    projectiles:[],
    // 구르기
    rollTimer:0, rollCooldown:0.8, rolling:false, rollDur:0.3,
    rollVx:0, rollVy:0,
    invTimer:0,  // 무적 시간
    // 연출
    hurtFlash:0,
    animTimer:0,
    dead:false,

    get hitbox(){ return { x:this.x-this.w/2, y:this.y-this.h/2, w:this.w, h:this.h }; },
    get alive(){ return this.hp>0; },

    reset(mx,my){
        this.x=mx; this.y=my;
        this.atkTimer=0; this.atkActive=false;
        this.magicTimer=0; this.rollTimer=0; this.rolling=false;
        this.invTimer=0; this.hurtFlash=0; this.dead=false;
        this.projectiles=[];
    },

    takeDamage(dmg){
        if(this.invTimer>0) return;
        const actual=Math.max(1, dmg - this.def);
        this.hp = Math.max(0, this.hp - actual);
        this.hurtFlash=0.3;
        this.invTimer=0.8;
        FloatTexts.add(this.x, this.y-40, '-'+actual, '#ff4040', 22);
        Particles.emit(this.x, this.y, '#ff4040', 8);
        if(this.hp<=0){ this.dead=true; }
    },

    tryAttack(world){
        if(this.atkTimer>0||this.rolling) return;
        this.atkTimer=this.atkCooldown;
        this.atkActive=true;
        const reach=52, side=40;
        const hb=this.hitbox;
        switch(this.dir){
            case 0: this.atkBox={x:hb.x-side/2,y:hb.y+hb.h,   w:hb.w+side,h:reach}; break;
            case 1: this.atkBox={x:hb.x-side/2,y:hb.y-reach,   w:hb.w+side,h:reach}; break;
            case 2: this.atkBox={x:hb.x-reach, y:hb.y-side/2,  w:reach,h:hb.h+side}; break;
            case 3: this.atkBox={x:hb.x+hb.w,  y:hb.y-side/2,  w:reach,h:hb.h+side}; break;
        }
        setTimeout(()=>{ this.atkActive=false; }, 200);
    },

    tryMagic(){
        if(this.magicTimer>0||this.mp<10||this.rolling) return;
        this.magicTimer=this.magicCooldown;
        this.mp-=10;
        let vx=0,vy=0, spd=320;
        switch(this.dir){
            case 0: vy= spd; break;
            case 1: vy=-spd; break;
            case 2: vx=-spd; break;
            case 3: vx= spd; break;
        }
        this.projectiles.push({ x:this.x, y:this.y, vx, vy, life:1.8, r:10 });
        Particles.emit(this.x, this.y, '#6060ff', 6);
    },

    tryRoll(){
        if(this.rollTimer>0) return;
        let vx=0,vy=0;
        if(Input.isDown('KeyA'))vx=-1; if(Input.isDown('KeyD'))vx=1;
        if(Input.isDown('KeyW'))vy=-1; if(Input.isDown('KeyS'))vy=1;
        const len=Math.hypot(vx,vy)||1; vx/=len; vy/=len;
        this.rolling=true; this.rollVx=vx; this.rollVy=vy;
        this.rollTimer=this.rollCooldown;
        this.invTimer=this.rollDur;
        setTimeout(()=>{ this.rolling=false; }, this.rollDur*1000);
    },

    update(dt, world){
        if(!this.alive||Game.state==='dialogue'||Game.state==='inventory'||Game.state==='paused') return;

        this.atkTimer    = Math.max(0, this.atkTimer    - dt);
        this.magicTimer  = Math.max(0, this.magicTimer  - dt);
        this.rollTimer   = Math.max(0, this.rollTimer   - dt);
        this.invTimer    = Math.max(0, this.invTimer    - dt);
        this.hurtFlash   = Math.max(0, this.hurtFlash   - dt);
        this.animTimer  += dt;
        this.mp = Math.min(this.maxMp, this.mp + this.mpRegen * dt);

        // 이동
        let vx=0,vy=0;
        if(!this.rolling){
            if(Input.isDown('KeyA')){ vx=-1; this.dir=2; }
            if(Input.isDown('KeyD')){ vx= 1; this.dir=3; }
            if(Input.isDown('KeyW')){ vy=-1; this.dir=1; }
            if(Input.isDown('KeyS')){ vy= 1; this.dir=0; }
            if(vx&&vy){ vx*=0.707; vy*=0.707; }
        } else {
            vx=this.rollVx; vy=this.rollVy;
        }
        const sp = this.rolling ? this.speed*2.2 : this.speed;
        const nx=this.x+vx*sp*dt, ny=this.y+vy*sp*dt;
        if(!this._collidesX(nx,this.y,world)) this.x=nx;
        if(!this._collidesX(this.x,ny,world)) this.y=ny;
        // 맵 클램프
        const md=world.currentMap;
        this.x=clamp(this.x, this.w/2, md.w*TS-this.w/2);
        this.y=clamp(this.y, this.h/2, md.h*TS-this.h/2);

        // 조작키
        if(Input.justPressed('KeyJ')) this.tryAttack(world);
        if(Input.justPressed('KeyK')) this.tryMagic();
        if(Input.justPressed('Space')) this.tryRoll();

        // 발사체 업데이트
        this.projectiles = this.projectiles.filter(p=>{
            p.x+=p.vx*dt; p.y+=p.vy*dt; p.life-=dt;
            const ptx=Math.floor(p.x/TS), pty=Math.floor(p.y/TS);
            const hitWall=isSolid(ptx,pty,md.tiles);
            if(hitWall){ Particles.emit(p.x,p.y,'#4040ff',8); return false; }
            return p.life>0;
        });
    },

    _collidesX(px,py,world){
        const hw=this.w/2-2, hh=this.h/2-2;
        const pts=[[px-hw,py-hh],[px+hw,py-hh],[px-hw,py+hh],[px+hw,py+hh]];
        return pts.some(([cx,cy])=>isSolid(Math.floor(cx/TS),Math.floor(cy/TS),world.currentMap.tiles));
    },

    draw(cam){
        const sx=this.x-cam.x, sy=this.y-cam.y;
        const W=this.w, H=this.h;

        // 그림자
        ctx.fillStyle='rgba(0,0,0,.3)';
        ctx.beginPath(); ctx.ellipse(sx,sy+H*.4,W*.4,8,0,0,Math.PI*2); ctx.fill();

        // 무적 깜빡임
        if(this.invTimer>0 && Math.floor(this.invTimer*10)%2===0) return;

        // 몸통
        ctx.fillStyle = this.hurtFlash>0?'#ff8080':'#4a90d9';
        ctx.fillRect(sx-W/2, sy-H/2, W, H);

        // 갑옷 디테일
        ctx.fillStyle='#2a60a0';
        ctx.fillRect(sx-W/2, sy-H/2, W, 10);
        ctx.fillRect(sx-4, sy-H/2, 8, H);

        // 눈
        ctx.fillStyle='#fff';
        switch(this.dir){
            case 0: // 아래
                ctx.fillRect(sx-8,sy+2,6,6); ctx.fillRect(sx+2,sy+2,6,6);
                ctx.fillStyle='#000';
                ctx.fillRect(sx-6,sy+4,4,4); ctx.fillRect(sx+4,sy+4,4,4); break;
            case 1: // 위
                ctx.fillRect(sx-8,sy-10,6,6); ctx.fillRect(sx+2,sy-10,6,6);
                ctx.fillStyle='#000';
                ctx.fillRect(sx-6,sy-8,4,4); ctx.fillRect(sx+4,sy-8,4,4); break;
            case 2: // 왼쪽
                ctx.fillRect(sx-14,sy-4,6,6);
                ctx.fillStyle='#000'; ctx.fillRect(sx-14,sy-2,4,4); break;
            case 3: // 오른쪽
                ctx.fillRect(sx+8,sy-4,6,6);
                ctx.fillStyle='#000'; ctx.fillRect(sx+10,sy-2,4,4); break;
        }

        // 검 (방향에 따라)
        ctx.fillStyle='#c0c0c0';
        switch(this.dir){
            case 0: ctx.fillRect(sx+W/2-4, sy+4,  6, 28); break;
            case 1: ctx.fillRect(sx+W/2-4, sy-H/2-22,6,28); break;
            case 2: ctx.fillRect(sx-W/2-26,sy-4,  28,6); break;
            case 3: ctx.fillRect(sx+W/2,   sy-4,  28,6); break;
        }
        ctx.fillStyle='#8b4513';
        switch(this.dir){
            case 0: ctx.fillRect(sx+W/2-6, sy+4,  10,8); break;
            case 1: ctx.fillRect(sx+W/2-6, sy-H/2-8,10,8); break;
            case 2: ctx.fillRect(sx-W/2-4, sy-6,  8,12); break;
            case 3: ctx.fillRect(sx+W/2-4, sy-6,  8,12); break;
        }

        // 공격 범위 (디버그 아님, 살짝 보이게)
        if(this.atkActive){
            ctx.save();
            ctx.globalAlpha=0.25; ctx.fillStyle='#ffffaa';
            ctx.fillRect(this.atkBox.x-cam.x,this.atkBox.y-cam.y,this.atkBox.w,this.atkBox.h);
            ctx.restore();
        }

        // 발사체
        this.projectiles.forEach(p=>{
            const pulse=Math.sin(Date.now()*.01)*3;
            ctx.save(); ctx.globalAlpha=0.9;
            ctx.fillStyle='#8080ff';
            ctx.beginPath(); ctx.arc(p.x-cam.x,p.y-cam.y,p.r+pulse,0,Math.PI*2); ctx.fill();
            ctx.fillStyle='#ffffff';
            ctx.beginPath(); ctx.arc(p.x-cam.x,p.y-cam.y,p.r*.4,0,Math.PI*2); ctx.fill();
            ctx.restore();
        });
    }
};

// ─────────────────────────────────────────────────────────────
//  적 클래스
// ─────────────────────────────────────────────────────────────
const ENEMY_DEFS = {
    goblin:     { name:'고블린',   col:'#50b050', w:30, h:30, hp:40,  atk:8,  spd:95,  xp:20, aggroR:200, atkR:40 },
    skeleton:   { name:'해골 전사',col:'#c0c0c0', w:32, h:34, hp:70,  atk:14, spd:80,  xp:35, aggroR:220, atkR:42 },
    dark_knight:{ name:'암흑 기사',col:'#304050', w:38, h:38, hp:120, atk:20, spd:65,  xp:60, aggroR:180, atkR:48 },
    boss:       { name:'마왕 자레스',col:'#6020c0',w:60, h:60, hp:450, atk:28, spd:70,  xp:999,aggroR:600, atkR:70 },
};

class Enemy {
    constructor(type, x, y){
        const def = ENEMY_DEFS[type];
        Object.assign(this, {...def});
        this.type=type; this.x=x; this.y=y;
        this.maxHp=def.hp; this.hp=def.hp;
        this.state='idle'; // idle|chase|attack|hurt|dead
        this.idleTimer=rnd(1,3);
        this.atkTimer=0; this.atkCooldown=type==='boss'?1.0:1.2;
        this.hurtTimer=0;
        this.deadTimer=0;
        this.dx=0; this.dy=0;
        this.phase=1; // boss phases
        // boss: special attacks
        this.specialTimer=0; this.specialCooldown=5;
    }

    get hitbox(){ return { x:this.x-this.w/2, y:this.y-this.h/2, w:this.w, h:this.h }; }
    get alive(){ return this.hp>0; }

    takeDamage(dmg){
        if(!this.alive) return;
        const actual=Math.max(1, dmg);
        this.hp=Math.max(0,this.hp-actual);
        this.hurtTimer=0.2;
        this.state='hurt';
        FloatTexts.add(this.x,this.y-40,'-'+actual,'#ffdd44',20);
        Particles.emit(this.x,this.y, this.col, 8);
        if(!this.alive){ this.state='dead'; this.deadTimer=0.6; }
    }

    update(dt, tiles){
        this.atkTimer=Math.max(0,this.atkTimer-dt);
        this.specialTimer=Math.max(0,this.specialTimer-dt);

        if(this.state==='dead'){
            this.deadTimer-=dt;
            return;
        }
        if(this.state==='hurt'){
            this.hurtTimer-=dt;
            if(this.hurtTimer<=0) this.state='chase';
            return;
        }

        const px=Player.x, py=Player.y;
        const d=dist(this.x,this.y,px,py);

        // boss phase 2
        if(this.type==='boss'&&this.phase===1&&this.hp<this.maxHp*.5){
            this.phase=2; this.spd=110; this.atkCooldown=0.7;
            FloatTexts.add(this.x,this.y-80,'第二形態!!','#ff4040',28);
            Particles.emit(this.x,this.y,'#ff0000',30,300);
        }

        switch(this.state){
            case 'idle':
                this.idleTimer-=dt;
                if(d<this.aggroR) this.state='chase';
                if(this.idleTimer<=0){
                    this.dx=rnd(-1,1); this.dy=rnd(-1,1);
                    const len=Math.hypot(this.dx,this.dy)||1;
                    this.dx/=len; this.dy/=len;
                    this.idleTimer=rnd(1.5,3);
                }
                this._move(this.dx*this.spd*.4*dt, this.dy*this.spd*.4*dt, tiles);
                break;

            case 'chase':
                if(d>this.aggroR*1.5){ this.state='idle'; break; }
                if(d<this.atkR){ this.state='attack'; break; }
                const nx=(px-this.x)/d, ny=(py-this.y)/d;
                this._move(nx*this.spd*dt, ny*this.spd*dt, tiles);
                break;

            case 'attack':
                if(d>this.atkR*1.4){ this.state='chase'; break; }
                if(this.atkTimer<=0){
                    this.atkTimer=this.atkCooldown;
                    Player.takeDamage(this.atk);
                }
                break;
        }

        // Boss special: wave of projectiles
        if(this.type==='boss'&&this.alive&&this.specialTimer<=0){
            this.specialTimer=this.specialCooldown;
            World.bossProjectiles=World.bossProjectiles||[];
            const count=this.phase===2?8:5;
            for(let i=0;i<count;i++){
                const a=(Math.PI*2/count)*i;
                World.bossProjectiles.push({ x:this.x, y:this.y, vx:Math.cos(a)*180, vy:Math.sin(a)*180, life:2 });
            }
        }
    }

    _move(dx,dy,tiles){
        const nx=this.x+dx, ny=this.y+dy;
        const hw=this.w/2-2, hh=this.h/2-2;
        const checkX=[[nx+hw,this.y-hh],[nx+hw,this.y+hh],[nx-hw,this.y-hh],[nx-hw,this.y+hh]];
        const checkY=[[this.x+hw,ny-hh],[this.x+hw,ny+hh],[this.x-hw,ny-hh],[this.x-hw,ny+hh]];
        if(!checkX.some(([cx,cy])=>isSolid(Math.floor(cx/TS),Math.floor(cy/TS),tiles))) this.x=nx;
        if(!checkY.some(([cx,cy])=>isSolid(Math.floor(cx/TS),Math.floor(cy/TS),tiles))) this.y=ny;
    }

    draw(cam){
        if(this.state==='dead'&&this.deadTimer<=0) return;
        const sx=this.x-cam.x, sy=this.y-cam.y;
        const W=this.w, H=this.h;
        const alpha=this.state==='dead'?this.deadTimer/.6:1;

        ctx.save(); ctx.globalAlpha=alpha;

        // 그림자
        ctx.fillStyle='rgba(0,0,0,.3)';
        ctx.beginPath(); ctx.ellipse(sx,sy+H*.4,W*.4,8,0,0,Math.PI*2); ctx.fill();

        // 몸통
        const flash=this.hurtTimer>0;
        ctx.fillStyle = flash?'#ffffff':this.col;
        ctx.fillRect(sx-W/2, sy-H/2, W, H);

        if(this.type==='boss'){
            // 보스 왕관
            ctx.fillStyle='#ffd700';
            ctx.fillRect(sx-W/2, sy-H/2-12, W, 12);
            ctx.fillRect(sx-W/2+6, sy-H/2-22, 10, 10);
            ctx.fillRect(sx,       sy-H/2-22, 10, 10);
            ctx.fillRect(sx+W/2-16,sy-H/2-22, 10, 10);
            // 보스 눈
            ctx.fillStyle='#ff0000';
            ctx.fillRect(sx-14,sy-8,10,10); ctx.fillRect(sx+4,sy-8,10,10);
        } else {
            // 적 눈
            ctx.fillStyle='#ff2020';
            ctx.fillRect(sx-8,sy-6,6,6); ctx.fillRect(sx+2,sy-6,6,6);
        }

        // HP 바
        const bw=W+10, bh=5, bx=sx-bw/2, bby=sy-H/2-14;
        ctx.fillStyle='#333'; ctx.fillRect(bx,bby,bw,bh);
        const pct=this.hp/this.maxHp;
        ctx.fillStyle=pct>.5?'#50d050':pct>.25?'#f0a000':'#f03030';
        ctx.fillRect(bx,bby,bw*pct,bh);

        ctx.restore();
    }
}

// ─────────────────────────────────────────────────────────────
//  NPC
// ─────────────────────────────────────────────────────────────
class NPC {
    constructor(def){
        this.x=def.x; this.y=def.y; this.name=def.name; this.lines=def.lines;
        this.w=36; this.h=36; this.talked=false;
    }
    interact(){
        Dialogue.start(this.name, this.lines);
        this.talked=true;
    }
    draw(cam){
        const sx=this.x-cam.x, sy=this.y-cam.y;
        // 그림자
        ctx.fillStyle='rgba(0,0,0,.2)';
        ctx.beginPath(); ctx.ellipse(sx,sy+16,14,5,0,0,Math.PI*2); ctx.fill();
        // 몸통
        ctx.fillStyle=this.talked?'#b0a080':'#e0c090';
        ctx.fillRect(sx-18,sy-18,36,36);
        ctx.fillStyle='#8060a0';
        ctx.fillRect(sx-18,sy-18,36,10);
        // 얼굴
        ctx.fillStyle='#fff'; ctx.fillRect(sx-8,sy-8,6,6); ctx.fillRect(sx+2,sy-8,6,6);
        ctx.fillStyle='#000'; ctx.fillRect(sx-6,sy-6,4,4); ctx.fillRect(sx+4,sy-6,4,4);
        // 이름 태그
        ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(sx-30,sy-38,60,16);
        ctx.fillStyle='#ffd700'; ctx.font='11px "Courier New"';
        ctx.textAlign='center'; ctx.fillText(this.name,sx,sy-26); ctx.textAlign='left';
        // 상호작용 힌트
        const d=dist(this.x,this.y,Player.x,Player.y);
        if(d<80){
            ctx.fillStyle='rgba(0,0,0,.8)'; ctx.fillRect(sx-25,sy-55,50,16);
            ctx.fillStyle='#fff'; ctx.font='11px "Courier New"';
            ctx.textAlign='center'; ctx.fillText('[E] 대화',sx,sy-43); ctx.textAlign='left';
        }
    }
}

// ─────────────────────────────────────────────────────────────
//  아이템 픽업
// ─────────────────────────────────────────────────────────────
class ItemPickup {
    constructor(type,x,y){
        this.type=type; this.x=x; this.y=y; this.r=14; this.collected=false;
        this.bobTimer=rnd(0,Math.PI*2);
    }
    update(dt){ this.bobTimer+=dt*2; }
    draw(cam){
        const sx=this.x-cam.x;
        const sy=this.y-cam.y+Math.sin(this.bobTimer)*4;
        const def=ITEM_DEFS[this.type]||{icon:'?',color:'#fff'};
        // 반짝이는 원
        const pulse=Math.sin(this.bobTimer)*4;
        ctx.save(); ctx.globalAlpha=0.4+Math.sin(this.bobTimer)*.2;
        ctx.fillStyle=def.color;
        ctx.beginPath(); ctx.arc(sx,sy,this.r+pulse,0,Math.PI*2); ctx.fill();
        ctx.restore();
        ctx.fillStyle=def.color;
        ctx.beginPath(); ctx.arc(sx,sy,this.r,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='#fff'; ctx.font='16px serif';
        ctx.textAlign='center'; ctx.fillText(def.icon,sx,sy+5); ctx.textAlign='left';

        const d=dist(this.x,this.y,Player.x,Player.y);
        if(d<60){
            ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(sx-28,sy-32,56,15);
            ctx.fillStyle='#fff'; ctx.font='10px "Courier New"';
            ctx.textAlign='center'; ctx.fillText('[E] 줍기',sx,sy-22); ctx.textAlign='left';
        }
    }
}

// ─────────────────────────────────────────────────────────────
//  보물 상자
// ─────────────────────────────────────────────────────────────
class Chest {
    constructor(tx,ty,item){
        this.x=tx*TS+TS/2; this.y=ty*TS+TS/2;
        this.item=item; this.opened=false;
    }
    draw(cam){
        const sx=this.x-cam.x, sy=this.y-cam.y;
        ctx.fillStyle=this.opened?'#8b6914':'#daa520';
        ctx.fillRect(sx-18,sy-14,36,28);
        ctx.fillStyle=this.opened?'#5a4010':'#b8860b';
        ctx.fillRect(sx-18,sy-14,36,10);
        if(!this.opened){
            ctx.fillStyle='#fff';
            ctx.beginPath(); ctx.arc(sx,sy+2,4,0,Math.PI*2); ctx.fill();
        }
        const d=dist(this.x,this.y,Player.x,Player.y);
        if(!this.opened&&d<60){
            ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(sx-28,sy-32,56,15);
            ctx.fillStyle='#ffd700'; ctx.font='10px "Courier New"';
            ctx.textAlign='center'; ctx.fillText('[E] 열기',sx,sy-21); ctx.textAlign='left';
        }
    }
}

// ─────────────────────────────────────────────────────────────
//  표지판
// ─────────────────────────────────────────────────────────────
class Sign {
    constructor(def){
        this.x=def.tx*TS+TS/2; this.y=def.ty*TS+TS/2; this.lines=def.lines;
    }
    draw(cam){
        const d=dist(this.x,this.y,Player.x,Player.y);
        if(d<70){
            const sx=this.x-cam.x, sy=this.y-cam.y;
            ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(sx-25,sy-36,52,15);
            ctx.fillStyle='#fff'; ctx.font='10px "Courier New"';
            ctx.textAlign='center'; ctx.fillText('[E] 읽기',sx+1,sy-24); ctx.textAlign='left';
        }
    }
}

// ─────────────────────────────────────────────────────────────
//  월드 (맵 관리)
// ─────────────────────────────────────────────────────────────
const World = {
    currentMap: null,
    enemies: [],
    npcs: [],
    items: [],
    chests: [],
    signs: [],
    bossDefeated: false,
    bossProjectiles: [],

    load(mapKey){
        const md = MAPS[mapKey];
        this.currentMap = md;
        this.enemies = [];
        this.npcs = [];
        this.items = [];
        this.chests = [];
        this.signs = [];
        this.bossProjectiles = [];

        (md.enemies||[]).forEach(e => this.enemies.push(new Enemy(e.type, e.x, e.y)));
        (md.npcs||[]).forEach(n  => this.npcs.push(new NPC(n)));
        (md.items||[]).forEach(i => this.items.push(new ItemPickup(i.type, i.x, i.y)));
        (md.chests||[]).forEach(c=> this.chests.push(new Chest(c.tx, c.ty, c.item)));
        (md.signs||[]).forEach(s => this.signs.push(new Sign(s)));
    },

    update(dt){
        const md=this.currentMap;

        // 적 업데이트
        this.enemies.forEach(e => e.update(dt, md.tiles));
        this.enemies = this.enemies.filter(e => !(e.state==='dead'&&e.deadTimer<=0));

        // 보스 발사체
        this.bossProjectiles = this.bossProjectiles.filter(p => {
            p.x+=p.vx*dt; p.y+=p.vy*dt; p.life-=dt;
            if(isSolid(Math.floor(p.x/TS),Math.floor(p.y/TS),md.tiles)){
                Particles.emit(p.x,p.y,'#8040ff',6); return false;
            }
            const hb=Player.hitbox;
            if(rectHit(hb.x,hb.y,hb.w,hb.h, p.x-8,p.y-8,16,16)){
                Player.takeDamage(18); Particles.emit(p.x,p.y,'#ff4040',8); return false;
            }
            return p.life>0;
        });

        // 아이템 업데이트
        this.items.forEach(i=>i.update(dt));

        // 플레이어 공격 판정
        if(Player.atkActive){
            const ab=Player.atkBox;
            this.enemies.forEach(e=>{
                if(!e.alive) return;
                const hb=e.hitbox;
                if(rectHit(ab.x,ab.y,ab.w,ab.h, hb.x,hb.y,hb.w,hb.h)){
                    e.takeDamage(Player.atk);
                }
            });
        }

        // 플레이어 마법 발사체 판정
        Player.projectiles.forEach(p=>{
            this.enemies.forEach(e=>{
                if(!e.alive) return;
                const hb=e.hitbox;
                if(rectHit(hb.x,hb.y,hb.w,hb.h, p.x-p.r,p.y-p.r,p.r*2,p.r*2)){
                    e.takeDamage(Player.atk*1.8|0);
                    Particles.emit(p.x,p.y,'#8080ff',12);
                    p.life=-1;
                }
            });
        });

        // 보스 처치 확인
        if(md===MAP_BOSS && !this.bossDefeated && this.enemies.every(e=>!e.alive)){
            this.bossDefeated=true;
            setTimeout(()=>{ Game.state='win'; }, 1500);
        }

        // E 키 상호작용
        if(Input.justPressed('KeyE') && Game.state==='playing'){
            this._handleInteraction();
        }

        // 출구 체크
        if(Game.state==='playing'){
            this._checkExits();
        }
    },

    _handleInteraction(){
        const r=70;
        // NPC
        for(const npc of this.npcs){
            if(dist(Player.x,Player.y,npc.x,npc.y)<r){ npc.interact(); return; }
        }
        // 아이템
        for(let i=this.items.length-1;i>=0;i--){
            const it=this.items[i];
            if(dist(Player.x,Player.y,it.x,it.y)<r){
                if(Inventory.add(it.type)) this.items.splice(i,1);
                else FloatTexts.add(Player.x,Player.y-30,'인벤토리 가득!','#ff8080',18);
                return;
            }
        }
        // 상자
        for(const ch of this.chests){
            if(!ch.opened&&dist(Player.x,Player.y,ch.x,ch.y)<r){
                ch.opened=true;
                if(Inventory.add(ch.item)){
                    Particles.emit(ch.x,ch.y,'#ffd700',20,200);
                } else {
                    FloatTexts.add(Player.x,Player.y-30,'인벤토리 가득!','#ff8080',18);
                }
                return;
            }
        }
        // 표지판
        for(const sg of this.signs){
            if(dist(Player.x,Player.y,sg.x,sg.y)<r){
                Dialogue.start('표지판', sg.lines);
                return;
            }
        }
    },

    _checkExits(){
        const exits = this.currentMap.exits||[];
        for(const ex of exits){
            const ex_x = ex.tx * TS, ex_y = ex.ty * TS;
            const hb=Player.hitbox;
            if(rectHit(hb.x,hb.y,hb.w,hb.h, ex_x,ex_y,TS,TS)){
                // 열쇠 필요?
                if(ex.needsKey && !Inventory.hasKey()){
                    FloatTexts.add(Player.x,Player.y-50,'열쇠가 필요합니다!','#ff8080',18);
                    return;
                }
                // 보스 필요?
                if(ex.bossRequired && !this.bossDefeated) return;
                if(ex.needsKey) Inventory.removeKey();
                this._travel(ex.to, ex.toX, ex.toY);
                return;
            }
        }
    },

    _travel(toMap, toX, toY){
        Game.state='transitioning';
        Fade.fadeOut(()=>{
            this.load(toMap);
            Player.reset(toX, toY);
            Camera.x = clamp(toX-GW/2, 0, this.currentMap.w*TS-GW);
            Camera.y = clamp(toY-GH/2, 0, this.currentMap.h*TS-GH);
            Game.state='playing';
            Fade.fadeIn();
        });
    },

    drawTiles(cam){
        const md=this.currentMap;
        for(let ty=0;ty<md.h;ty++){
            for(let tx=0;tx<md.w;tx++){
                const tile=md.tiles[ty][tx];
                const alt=(tx+ty)%2===0;
                drawTile(tx,ty,tile,cam,alt);
            }
        }
        // 출구 표시
        (md.exits||[]).forEach(ex=>{
            const sx=ex.tx*TS-cam.x, sy=ex.ty*TS-cam.y;
            if(sx>GW||sx<-TS||sy>GH||sy<-TS) return;
            const pulse=Math.abs(Math.sin(Date.now()*.002));
            ctx.save(); ctx.globalAlpha=0.4+pulse*.3;
            ctx.fillStyle='#ffd700';
            ctx.fillRect(sx,sy,TS,TS);
            ctx.restore();
            ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(sx,sy+TS-16,TS,15);
            ctx.fillStyle='#fff'; ctx.font='10px "Courier New"';
            ctx.textAlign='center'; ctx.fillText(ex.label||'이동',sx+TS/2,sy+TS-5); ctx.textAlign='left';
        });
    },

    draw(cam){
        this.drawTiles(cam);
        // 보스 발사체
        this.bossProjectiles.forEach(p=>{
            const pulse=Math.sin(Date.now()*.02)*2;
            ctx.save(); ctx.globalAlpha=0.8;
            ctx.fillStyle='#c040ff';
            ctx.beginPath(); ctx.arc(p.x-cam.x,p.y-cam.y,10+pulse,0,Math.PI*2); ctx.fill();
            ctx.fillStyle='#ffffff';
            ctx.beginPath(); ctx.arc(p.x-cam.x,p.y-cam.y,4,0,Math.PI*2); ctx.fill();
            ctx.restore();
        });
        this.chests.forEach(c=>c.draw(cam));
        this.signs.forEach(s=>s.draw(cam));
        this.items.forEach(i=>i.draw(cam));
        this.npcs.forEach(n=>n.draw(cam));
        this.enemies.forEach(e=>e.draw(cam));
        Player.draw(cam);
        Particles.draw(cam);
        FloatTexts.draw(cam);
    }
};

// ─────────────────────────────────────────────────────────────
//  HUD
// ─────────────────────────────────────────────────────────────
function drawHUD(){
    // 반투명 HUD 패널
    ctx.fillStyle='rgba(0,0,0,.55)';
    ctx.fillRect(10,10,280,70);
    ctx.strokeStyle='rgba(255,215,0,.4)'; ctx.lineWidth=1;
    ctx.strokeRect(10,10,280,70);

    // HP
    ctx.fillStyle='#ff4444'; ctx.font='bold 14px "Courier New"';
    ctx.fillText('HP', 20, 32);
    const hpW=200, hpPct=Player.hp/Player.maxHp;
    ctx.fillStyle='#300'; ctx.fillRect(50,20,hpW,16);
    ctx.fillStyle = hpPct>.5?'#e03030':hpPct>.25?'#e08030':'#e03030';
    ctx.fillRect(50,20,hpW*hpPct,16);
    ctx.strokeStyle='rgba(255,255,255,.3)'; ctx.lineWidth=1; ctx.strokeRect(50,20,hpW,16);
    ctx.fillStyle='#fff'; ctx.font='12px "Courier New"';
    ctx.fillText(Math.ceil(Player.hp)+'/'+Player.maxHp, 258,33);

    // MP
    ctx.fillStyle='#4488ff'; ctx.font='bold 14px "Courier New"';
    ctx.fillText('MP', 20, 56);
    const mpW=200, mpPct=Player.mp/Player.maxMp;
    ctx.fillStyle='#003'; ctx.fillRect(50,44,mpW,16);
    ctx.fillStyle='#3060e0';
    ctx.fillRect(50,44,mpW*mpPct,16);
    ctx.strokeStyle='rgba(255,255,255,.3)'; ctx.strokeRect(50,44,mpW,16);
    ctx.fillStyle='#fff'; ctx.font='12px "Courier New"';
    ctx.fillText(Math.ceil(Player.mp)+'/'+Player.maxMp, 258,57);

    // 맵 이름
    const md=World.currentMap;
    if(md){
        ctx.fillStyle='rgba(0,0,0,.55)';
        ctx.fillRect(GW/2-100,10,200,26);
        ctx.fillStyle='#ffd700'; ctx.font='bold 15px "Courier New"';
        ctx.textAlign='center'; ctx.fillText(md.name, GW/2, 28); ctx.textAlign='left';
    }

    // 인벤토리 아이템 수
    ctx.fillStyle='rgba(0,0,0,.55)';
    ctx.fillRect(GW-120,10,110,26);
    ctx.fillStyle='#aaa'; ctx.font='13px "Courier New"';
    ctx.textAlign='right';
    ctx.fillText('아이템: '+Inventory.items.length+'/6  [I]', GW-15, 28);
    ctx.textAlign='left';

    // 쿨다운 아이콘
    const icons=[{label:'J 공격',cd:Player.atkTimer,max:Player.atkCooldown,col:'#ffcc00'},
                 {label:'K 마법',cd:Player.magicTimer,max:Player.magicCooldown,col:'#8080ff'},
                 {label:'□ 구르기',cd:Player.rollTimer,max:Player.rollCooldown,col:'#80ffcc'}];
    icons.forEach((ic,i)=>{
        const ix=10+i*95, iy=88;
        ctx.fillStyle='rgba(0,0,0,.55)'; ctx.fillRect(ix,iy,88,22);
        ctx.fillStyle=ic.cd>0?'#555':ic.col; ctx.font='11px "Courier New"';
        ctx.fillText(ic.label, ix+5, iy+15);
        if(ic.cd>0){
            ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(ix,iy,88*(ic.cd/ic.max),22);
        }
    });
}

// ─────────────────────────────────────────────────────────────
//  게임 상태 / 화면들
// ─────────────────────────────────────────────────────────────
const Game = {
    state: 'title',  // title|playing|dialogue|inventory|paused|gameover|win|transitioning

    // 타이틀 화면
    drawTitle(){
        // 배경
        const grad=ctx.createLinearGradient(0,0,0,GH);
        grad.addColorStop(0,'#0a0010'); grad.addColorStop(1,'#1a0030');
        ctx.fillStyle=grad; ctx.fillRect(0,0,GW,GH);

        // 별
        ctx.fillStyle='#ffffff';
        for(let i=0;i<80;i++){
            const sx=(Math.sin(i*127.1)*0.5+0.5)*GW;
            const sy=(Math.sin(i*311.7)*0.5+0.5)*GH;
            const r=Math.sin(Date.now()*.001+i)*.5+1;
            ctx.beginPath(); ctx.arc(sx,sy,r,0,Math.PI*2); ctx.fill();
        }

        // 로고
        ctx.textAlign='center';
        ctx.fillStyle='rgba(0,0,0,.5)';
        ctx.font='bold 70px "Courier New"';
        ctx.fillText('용사의 여정', GW/2+4, 164);
        const tg=ctx.createLinearGradient(GW/2-250,0,GW/2+250,0);
        tg.addColorStop(0,'#c8a000'); tg.addColorStop(.5,'#ffffff'); tg.addColorStop(1,'#c8a000');
        ctx.fillStyle=tg; ctx.font='bold 68px "Courier New"';
        ctx.fillText('용사의 여정', GW/2, 160);

        ctx.fillStyle='#c8a0ff'; ctx.font='22px "Courier New"';
        ctx.fillText('마왕 자레스를 쓰러트려라', GW/2, 210);

        // 스토리 요약
        ctx.fillStyle='rgba(0,0,0,.5)'; ctx.fillRect(GW/2-320,250,640,180);
        ctx.strokeStyle='rgba(200,160,0,.4)'; ctx.lineWidth=1; ctx.strokeRect(GW/2-320,250,640,180);
        ctx.fillStyle='#b0b0d0'; ctx.font='15px "Courier New"';
        const storyLines=[
            '어둠의 왕 자레스가 엘도리아 왕국을 짓누른 지 1년이 흘렀다.',
            '왕국의 마지막 희망, 전설의 용사가 마침내 모습을 드러냈다.',
            '마을을 시작으로 어둠의 숲, 마왕의 던전을 헤쳐나가',
            '왕좌에 앉은 자레스에게 도전하라.',
            '',
            '이 땅에 다시 빛을 되찾을 자는 오직 너뿐이다.'
        ];
        storyLines.forEach((l,i)=> ctx.fillText(l, GW/2, 278+i*23));

        // 조작키 힌트
        const blink=Math.floor(Date.now()/600)%2===0;
        ctx.fillStyle=blink?'#ffd700':'#c8a000';
        ctx.font='bold 20px "Courier New"';
        ctx.fillText('[ Enter ] 또는 [ 아무 키 ] 를 눌러 시작', GW/2, GH-50);
        ctx.fillStyle='rgba(255,255,255,.3)';
        ctx.font='13px "Courier New"';
        ctx.fillText('조작: WASD 이동 | J 공격 | K 마법 | E 상호작용 | Space 구르기 | I 인벤토리 | Esc 일시정지', GW/2, GH-20);
        ctx.textAlign='left';
    },

    drawPause(){
        ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(0,0,GW,GH);
        ctx.textAlign='center';
        ctx.fillStyle='#ffd700'; ctx.font='bold 42px "Courier New"';
        ctx.fillText('일시정지', GW/2, GH/2-80);
        ctx.fillStyle='#ccc'; ctx.font='18px "Courier New"';
        const lines=['[ Escape / P ] 계속', '','조작법 요약:',
                     'WASD - 이동     J - 검 공격','K - 마법 (MP -10)   Space - 구르기 (무적)',
                     'E - 상호작용/줍기   I - 인벤토리'];
        lines.forEach((l,i)=> ctx.fillText(l, GW/2, GH/2-30+i*28));
        ctx.textAlign='left';
    },

    drawGameOver(){
        const grad=ctx.createLinearGradient(0,0,0,GH);
        grad.addColorStop(0,'#200000'); grad.addColorStop(1,'#000');
        ctx.fillStyle=grad; ctx.fillRect(0,0,GW,GH);
        ctx.textAlign='center';
        ctx.fillStyle='#ff2020'; ctx.font='bold 72px "Courier New"';
        ctx.fillText('GAME OVER', GW/2, GH/2-60);
        ctx.fillStyle='#aa6060'; ctx.font='20px "Courier New"';
        ctx.fillText('용사는 마왕의 어둠에 삼켜졌다...', GW/2, GH/2+10);
        ctx.fillStyle=Math.floor(Date.now()/600)%2?'#fff':'#aaa';
        ctx.font='18px "Courier New"';
        ctx.fillText('[ Enter ] 처음부터 다시', GW/2, GH/2+70);
        ctx.textAlign='left';
    },

    drawWin(){
        const t=Date.now()*.001;
        const grad=ctx.createLinearGradient(0,0,0,GH);
        grad.addColorStop(0,'#000820'); grad.addColorStop(1,'#102040');
        ctx.fillStyle=grad; ctx.fillRect(0,0,GW,GH);
        // 별 효과
        for(let i=0;i<120;i++){
            const sx=(Math.sin(i*127.1)*0.5+0.5)*GW;
            const sy=(Math.sin(i*311.7)*0.5+0.5)*GH;
            const r=Math.abs(Math.sin(t+i))*2+0.5;
            ctx.fillStyle=`hsl(${(i*37+t*30)%360},100%,80%)`;
            ctx.beginPath(); ctx.arc(sx,sy,r,0,Math.PI*2); ctx.fill();
        }
        ctx.textAlign='center';
        const rg=ctx.createLinearGradient(GW/2-300,0,GW/2+300,0);
        rg.addColorStop(0,'#ffd700'); rg.addColorStop(.5,'#ffffff'); rg.addColorStop(1,'#ffd700');
        ctx.fillStyle=rg; ctx.font='bold 60px "Courier New"';
        ctx.fillText('Victory!!', GW/2, GH/2-110);
        ctx.fillStyle='#c0d8ff'; ctx.font='20px "Courier New"';
        const winLines=[
            '마왕 자레스가 쓰러졌다.',
            '천 년의 어둠이 걷히고 엘도리아 왕국에',
            '따뜻한 햇빛이 돌아왔다.',
            '',
            '용사의 이름은 영원히 전설로 기억될 것이다.'
        ];
        winLines.forEach((l,i)=>ctx.fillText(l,GW/2,GH/2-50+i*28));
        ctx.fillStyle=Math.floor(Date.now()/700)%2?'#ffd700':'#c8a000';
        ctx.font='bold 18px "Courier New"';
        ctx.fillText('[ Enter ] 타이틀로', GW/2, GH-50);
        ctx.textAlign='left';
    },

    startNew(){
        Inventory.items=[];
        Player.hp=Player.maxHp; Player.mp=Player.maxMp;
        Player.atk=12; Player.def=3; Player.dead=false;
        Particles.list=[]; FloatTexts.list=[];
        World.load('village');
        const sp=MAP_VILLAGE.playerStart;
        Player.reset(sp.x, sp.y);
        Camera.x=clamp(sp.x-GW/2,0,MAP_VILLAGE.w*TS-GW);
        Camera.y=clamp(sp.y-GH/2,0,MAP_VILLAGE.h*TS-GH);
        this.state='playing';
        Fade.fadeIn();
        // 인트로 대화
        setTimeout(()=>{
            if(Game.state==='playing')
                Dialogue.start('나레이션',[
                    '이곳은 엘도리아 마을이다.',
                    '용사여, 마을을 둘러보고 현자 에르완을 찾아라.',
                    '중앙 광장의 표지판에서 조작법을 확인할 수 있다.',
                    '준비가 되면 남쪽 출구를 통해 숲으로 향하라.'
                ]);
        }, 1000);
    }
};

// ─────────────────────────────────────────────────────────────
//  메인 루프
// ─────────────────────────────────────────────────────────────
let lastTime = 0;
function loop(ts){
    requestAnimationFrame(loop);
    const dt = Math.min((ts - lastTime) / 1000, 0.05);
    lastTime = ts;

    // ── UPDATE ──
    Fade.update(dt);
    Dialogue.update(dt);

    switch(Game.state){
        case 'title':
            // 입력은 titleStart() 직접 리스너가 처리함
            break;

        case 'playing':
            Player.update(dt, World);
            World.update(dt);
            Camera.update(Player.x, Player.y, World.currentMap.w, World.currentMap.h);
            Particles.update(dt);
            FloatTexts.update(dt);
            if(Player.dead){ Game.state='gameover'; }
            if(Input.justPressed('KeyI')) Game.state='inventory';
            if(Input.justPressed('Escape')||Input.justPressed('KeyP')) Game.state='paused';
            break;

        case 'dialogue':
            Particles.update(dt);
            FloatTexts.update(dt);
            if(Input.justPressed('KeyE')||Input.justPressed('Enter')||Input.justPressed('Space'))
                Dialogue.advance();
            break;

        case 'inventory':
            if(Input.justPressed('KeyI')||Input.justPressed('Escape')){
                Game.state='playing';
            } else {
                // 아이템 사용: Q W E R T Y (Input.clear() 전에 처리)
                ['KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY'].forEach((k,i)=>{
                    if(Input.justPressed(k)) Inventory.use(i);
                });
            }
            break;

        case 'paused':
            if(Input.justPressed('Escape')||Input.justPressed('KeyP')) Game.state='playing';
            break;

        case 'gameover':
            if(Input.justPressed('Enter')){
                Fade.fadeOut(()=>{ Game.startNew(); });
            }
            break;

        case 'win':
            if(Input.justPressed('Enter')){
                Game.state='title'; Fade.fadeIn();
            }
            break;

        case 'transitioning':
            break;
    }

    Input.clear();

    // ── DRAW ──
    ctx.clearRect(0,0,GW,GH);

    if(Game.state==='title'){ Game.drawTitle(); Fade.draw(); return; }
    if(Game.state==='gameover'){ Game.drawGameOver(); Fade.draw(); return; }
    if(Game.state==='win'){ Game.drawWin(); Fade.draw(); return; }

    // 게임 화면
    if(World.currentMap){
        World.draw(Camera);
    }
    drawHUD();
    if(Game.state==='dialogue') Dialogue.draw();
    if(Game.state==='inventory') Inventory.draw();
    if(Game.state==='paused') Game.drawPause();
    Fade.draw();
}

// ─────────────────────────────────────────────────────────────
//  타이틀 직접 이벤트 리스너 (게임 루프 Input 우회)
// ─────────────────────────────────────────────────────────────
function titleStart() {
    if(Game.state !== 'title') return;
    // 중복 방지: 리스너 제거
    document.removeEventListener('click',   titleStart);
    document.removeEventListener('keydown', titleStart);
    // 즉시 전환 시작
    Game.state = 'transitioning';
    Fade.done  = false;
    Fade.dir   = 1;
    // alpha는 현재 값(0 또는 그 근처)에서 출발
    Fade.cb    = () => { Game.startNew(); };
}
document.addEventListener('click',   titleStart);
document.addEventListener('keydown', titleStart);

// ─────────────────────────────────────────────────────────────
//  전역 오류 핸들러 (브라우저에 에러 표시)
// ─────────────────────────────────────────────────────────────
window.addEventListener('error', (e) => {
    try {
        ctx.fillStyle = '#000'; ctx.fillRect(0,0,GW,GH);
        ctx.fillStyle = '#ff4040'; ctx.font = 'bold 20px monospace';
        ctx.fillText('⚠ 게임 오류 발생', 20, 50);
        ctx.font = '15px monospace'; ctx.fillStyle = '#ffa0a0';
        const msg = (e.message||'') + '  (줄 ' + e.lineno + ')';
        // 긴 메시지를 여러 줄로 나눠 표시
        for(let i=0; i<Math.min(msg.length/60+1,8); i++){
            ctx.fillText(msg.substring(i*60,(i+1)*60), 20, 85+i*22);
        }
        ctx.fillStyle = '#aaa'; ctx.font = '13px monospace';
        ctx.fillText('F12 → Console 탭에서 자세한 오류를 확인하세요', 20, GH-20);
    } catch(_){}
});

// ─────────────────────────────────────────────────────────────
//  초기화
// ─────────────────────────────────────────────────────────────
requestAnimationFrame(ts => { lastTime = ts; requestAnimationFrame(loop); });
